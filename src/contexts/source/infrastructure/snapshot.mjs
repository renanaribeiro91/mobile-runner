import { resolveBinary } from '../../../shared/process/resolve-binary.mjs';
import { createHash } from 'node:crypto';
import { createReadStream, constants } from 'node:fs';
import { readdir, lstat, readlink, realpath, copyFile, mkdir, chmod, symlink, rm, unlink } from 'node:fs/promises';
import { freeBytesOf } from '../../../shared/files/disk-free.mjs';
import path from 'node:path';
import { execFile } from '../../../shared/process/child.mjs';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
import { requireCondition } from '../../../shared/domain/errors.mjs';
import { inside, ownedPath } from '../../../shared/files/owned-paths.mjs';

export async function fileHash(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}
// Includes ignored files and .git; values never leave the hashing stream.
export async function fingerprint(root, { onFile } = {}) {
  // Tree enumeration is deterministic; file-content hashing can run with
  // bounded concurrency while the ordered digest stays byte-for-byte stable.
  const entries = []; let files = 0; let bytes = 0;
  async function visit(relative) {
    const full = path.join(root, relative);
    const before = await lstat(full);
    const entry = { relative, full, mode: before.mode, size: before.size };
    entries.push(entry);
    if (before.isSymbolicLink()) {
      entry.type = 'link'; entry.link = await readlink(full);
    } else if (before.isDirectory()) {
      entry.type = 'directory';
      for (const name of (await readdir(full)).sort()) await visit(path.join(relative, name));
    } else if (before.isFile()) {
      entry.type = 'file'; entry.before = before;
      files++; bytes += before.size;
    } else requireCondition(false, 'UNSUPPORTED_FILE_TYPE');
  }
  await visit('');
  const fileEntries = entries.filter(item => item.type === 'file');
  let cursor = 0;
  const concurrency = Math.min(4, fileEntries.length);
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (cursor < fileEntries.length) {
      const item = fileEntries[cursor++];
      item.digest = await fileHash(item.full);
      const after = await lstat(item.full);
      const before = item.before;
      requireCondition(before.ino === after.ino && before.size === after.size &&
        before.mtimeMs === after.mtimeMs, 'SOURCE_CHANGED_DURING_INSPECTION');
    }
  }));
  const hash = createHash('sha256');
  for (const item of entries) {
    hash.update(JSON.stringify([item.relative, item.mode, item.size]));
    if (item.type === 'link') hash.update(item.link);
    if (item.type === 'file') {
      hash.update(item.digest);
      onFile?.(item.relative, item.digest);
    }
  }
  return { sha256: hash.digest('hex'), files, bytes };
}

export async function snapshotInventory(source, excludes = []) {
  const root = await realpath(source); const entries = []; let bytes = 0;
  const excluded = rel => excludes.some(e => rel === e || rel.startsWith(`${e}${path.sep}`));
  async function visit(relative) {
    for (const name of (await readdir(path.join(root, relative))).sort()) {
      const rel = path.join(relative, name);
      if (excluded(rel)) continue;
      const full = path.join(root, rel); const s = await lstat(full);
      if (s.isSymbolicLink()) {
        let resolved;
        try { resolved = await realpath(full); } catch { requireCondition(false, 'SHADOW_LINK_INVALID', { path: rel }); }
        requireCondition(inside(root, resolved) && !excluded(path.relative(root, resolved)), 'SHADOW_LINK_ESCAPE', { path: rel });
        entries.push({ path: rel, type: 'link', target: path.relative(root, resolved) });
      } else if (s.isDirectory()) {
        entries.push({ path: rel, type: 'directory' }); await visit(rel);
      } else {
        requireCondition(s.isFile(), 'UNSUPPORTED_FILE_TYPE', { path: rel });
        entries.push({ path: rel, type: 'file', bytes: s.size, mode: s.mode, inode: s.ino }); bytes += s.size;
      }
    }
  }
  await visit('');
  return { root, bytes, entries };
}

export async function copySnapshot({ source, sessionRoot, name, excludes = [], quotaBytes, reserveBytes = 512 * 1024 ** 2, cow = true, signal }) {
  requireCondition(typeof name === 'string' && /^[a-z][a-z0-9._-]{0,92}$/.test(name), 'SNAPSHOT_NAME_INVALID');
  requireCondition(Number.isSafeInteger(quotaBytes) && quotaBytes > 0 &&
    Number.isSafeInteger(reserveBytes) && reserveBytes >= 0, 'DISK_BUDGET_REQUIRED');
  const inventory = await snapshotInventory(source, excludes);
  requireCondition(!inside(inventory.root, sessionRoot) && inventory.root !== sessionRoot, 'PATH_ESCAPE');
  const free = await freeBytesOf(sessionRoot);
  // quotaBytes is the logical size ceiling; physical disk budget differs by copy strategy.
  // For COW, require the platform to clone blocks (COPYFILE_FICLONE_FORCE) instead of silently
  // falling back to a full copy that would fill the developer's disk.
  requireCondition(inventory.bytes <= quotaBytes && reserveBytes <= free &&
    (!cow || process.platform === 'darwin' || typeof constants.COPYFILE_FICLONE_FORCE === 'number') &&
    (cow || inventory.bytes + reserveBytes <= free), 'DISK_BUDGET_INSUFFICIENT');
  const destination = await ownedPath(sessionRoot, `workspaces/${name}`);
  await mkdir(path.dirname(destination), { recursive: true, mode: 0o700 });
  await mkdir(destination, { mode: 0o700 }); // exclusive: never merge into an existing workspace
  // Capture the baseline file hashes to avoid rereading originals during clone validation.
  const expectedHashes = new Map();
  const before = await fingerprint(inventory.root, { onFile: (relative, digest) => expectedHashes.set(relative, digest) });
  const clonedDirectories = [];
  const covered = relative => clonedDirectories.some(directory => relative.startsWith(directory + path.sep));
  const linkPaths = inventory.entries.filter(entry => entry.type === 'link').map(entry => entry.path);
  for (const entry of inventory.entries.filter(e => e.type !== 'link')) {
    signal?.throwIfAborted();
    const target = await ownedPath(sessionRoot, path.relative(sessionRoot, path.join(destination, entry.path)));
    const origin = path.join(inventory.root, entry.path);
    const current = await lstat(origin);
    requireCondition(!current.isSymbolicLink(), 'SOURCE_CHANGED_DURING_INSPECTION');
    if (entry.type === 'directory') {
      if (!covered(entry.path)) {
        const prefix = entry.path + path.sep;
        // node_modules dominates cold-start time. A single APFS clone operation
        // avoids starting a cp process for every package file. The only allowed
        // excluded descendant is .bin; remove it before any child process starts.
        // All package symlinks have already passed the inventory containment check.
        const fastDependencies = entry.path === 'node_modules' && cow && process.platform === 'darwin' &&
          excludes.filter(x => x.startsWith(prefix)).every(x => x === 'node_modules/.bin');
        const cloneTree = cow && process.platform === 'darwin' &&
          (!excludes.some(exclude => exclude.startsWith(prefix)) &&
            !linkPaths.some(link => link.startsWith(prefix)) || fastDependencies);
        if (cloneTree) {
          // One clonefile-backed copy per safe subtree, not a subprocess per dependency file.
          // No symlinks or excluded descendants may enter this fast path.
          try { await execFileAsync(await resolveBinary('cp'), ['-cR', '-P', origin, target], {
            shell: false, cwd: sessionRoot, timeout: 240000,
            env: { PATH: process.env.PATH ?? '', HOME: sessionRoot }, signal }); }
          catch { requireCondition(false, 'SHADOW_WORKSPACE_INCOMPATIBLE', { path: entry.path }); }
          if (fastDependencies) {
            // Remove unverified/excluded entries first. Never walk or follow a
            // copied symlink: unlink only paths authenticated by the inventory.
            if (excludes.includes('node_modules/.bin')) {
              await rm(path.join(target, '.bin'), { recursive: true, force: true });
            }
            for (const relative of linkPaths.filter(link => link.startsWith(prefix))) {
              const copiedLink = path.join(destination, relative);
              requireCondition(inside(destination, copiedLink), 'PATH_ESCAPE');
              const linkInfo = await lstat(copiedLink);
              requireCondition(linkInfo.isSymbolicLink(), 'SHADOW_LINK_INVALID');
              await unlink(copiedLink);
            }
          }
          clonedDirectories.push(entry.path);
        } else await mkdir(target, { mode: 0o700 });
      }
      await chmod(target, 0o700);
    }
    else {
      requireCondition(current.ino === entry.inode && current.size === entry.bytes, 'SOURCE_CHANGED_DURING_INSPECTION');
      try {
        if (covered(entry.path)) {
          // Contents below a cloned directory are still individually verified below.
        } else if (cow && process.platform === 'darwin') {
          // macOS Node fs.copyFile(COPYFILE_FICLONE_FORCE) returns ENOSYS even on APFS;
          // cp -c invokes clonefile(2) and fails rather than doing a physical fallback.
          await execFileAsync(await resolveBinary('cp'), ['-c', origin, target], {
            shell: false, cwd: sessionRoot, timeout: 120000,
            env: { PATH: process.env.PATH ?? '', HOME: sessionRoot },
          });
        } else {
          await copyFile(origin, target, constants.COPYFILE_EXCL | (cow ? constants.COPYFILE_FICLONE_FORCE : 0));
        }
      } catch (error) {
        if (cow && (process.platform === 'darwin' ||
          ['ENOTSUP', 'ENOSYS', 'EINVAL', 'EOPNOTSUPP', 'EXDEV'].includes(error.code))) {
          requireCondition(false, 'SHADOW_WORKSPACE_INCOMPATIBLE', { path: entry.path });
        }
        throw error;
      }
      await chmod(target, (entry.mode & 0o100) ? 0o700 : 0o600);
      const copied = await lstat(target);
      requireCondition(copied.nlink === 1 && !(copied.ino === current.ino && copied.dev === current.dev), 'SHADOW_HARDLINK');
      requireCondition(await fileHash(target) === expectedHashes.get(entry.path), 'SNAPSHOT_HASH_MISMATCH');
    }
  }
  // Internal links are rebased to the copy; never retain absolute links into the source.
  for (const entry of inventory.entries.filter(e => e.type === 'link')) {
    const target = await ownedPath(sessionRoot, path.relative(sessionRoot, path.join(destination, entry.path)));
    await symlink(path.relative(path.dirname(target), path.join(destination, entry.target)), target);
  }
  const after = await fingerprint(inventory.root);
  requireCondition(before.sha256 === after.sha256, 'SOURCE_WRITE_DETECTED');
  const receipt = { destination, sourceFingerprint: before, bytes: inventory.bytes,
    entries: inventory.entries.length, copyStrategy: cow ? 'cow-required' : 'independent-copy' };
  // Live watcher owns this transient index; do not serialize huge path arrays in
  // session receipts or logs.
  Object.defineProperty(receipt, 'trackedPaths', {
    value: inventory.entries.filter(x => x.type === 'file').map(x => x.path),
    enumerable: false,
  });
  return receipt;
}
