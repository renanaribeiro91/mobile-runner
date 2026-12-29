import { spawn } from '../../../../../shared/process/execution/child/child.mjs';
import { mkdir, lstat, readdir } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { freeBytesOf } from '../../../../../shared/files/disk/disk-free.mjs';
import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { resolveBinary } from '../../../../../shared/process/execution/binary/resolve-binary.mjs';
import { windowsChildEnv } from '../../../../../shared/process/execution/binary/windows-env.mjs';
import { staysInProject } from '../../../domain/links/project-links.mjs';
import { git, gitEnv, shaValue } from '../command/git-command.mjs';

/** The exit code of a child, or why it could not run. */
const closed = child => new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
/** The version exactly as committed: whatever the project versions, its own scripts may need. */
export async function stageGitSource({ root: gitRoot, sha, destination, quotaBytes = 20 * 1024 ** 3, platform = process.platform }) {
  requireCondition(shaValue(sha), 'GIT_REF_INVALID');
  const tracked = await git(gitRoot, ['ls-tree', '-rlz', '--full-tree', sha], 30000);
  /** @type {Set<string>} The links of this version, each checked to stay inside it. */
  const links = new Set();
  // Ref archives consist only of normal files and links inside the project, and must fit the
  // logical quota and the physical disk BEFORE extracting any file.
  let bytes = 0;
  /** @type {string[]} */
  const files = [];
  for (const record of tracked.split('\0')) {
    if (!record) continue;
    const info = /^(100644|100755|120000) blob ([a-f0-9]{40,64})\s+(\d+)\t/.exec(record);
    requireCondition(info, 'GIT_ARCHIVE_UNSAFE');
    if (info[1] === '120000') {
      const location = record.slice(info[0].length);
      // Windows only creates links for an administrator.
      requireCondition(platform !== 'win32', 'GIT_LINKS_ON_WINDOWS');
      const target = await git(gitRoot, ['cat-file', 'blob', info[2]], 30000);
      // `git` answers without the spaces around the text: a target that has them is not the one that was read, so it is refused.
      requireCondition(Buffer.byteLength(target) === Number(info[3]) && staysInProject(location, target), 'GIT_ARCHIVE_UNSAFE');
      links.add(location);
    }
    bytes += Number(info[3]);
    files.push(record.slice(info[0].length));
    requireCondition(Number.isSafeInteger(bytes) && bytes <= quotaBytes, 'DISK_BUDGET_INSUFFICIENT');
  }
  requireCondition(bytes + 2 * 1024 ** 3 <= await freeBytesOf(path.dirname(destination)), 'DISK_BUDGET_INSUFFICIENT');
  await mkdir(destination, { recursive: true, mode: 0o700 });
  // Both programs are found before either starts: a git that ends while tar is still being looked for would end unheard, and its output would be lost.
  const [gitFile, tarFile] = await Promise.all([resolveBinary('git'), resolveBinary('tar')]);
  const archive = spawn(gitFile, ['-C', gitRoot, 'archive', '--format=tar', sha], { shell: false, stdio: ['ignore', 'pipe', 'ignore'], env: gitEnv });
  const untar = spawn(tarFile, ['-xf', '-', '-C', destination, ...(process.platform === 'win32' ? [] : ['--no-same-owner'])], { shell: false, stdio: ['pipe', 'ignore', 'ignore'], env: { ...windowsChildEnv(), PATH: process.env.PATH ?? '' } });
  // A tar that dies early closes the pipe: git has to stop with it instead of the write error taking the whole process down.
  void pipeline(archive.stdout, untar.stdin).catch(() => {});
  const [a, b] = await Promise.all([closed(archive), closed(untar)]);
  requireCondition(a === 0 && b === 0, 'GIT_ARCHIVE_FAILED');
  async function guard(directory) {
    for (const item of await readdir(directory, { withFileTypes: true })) {
      const p = path.join(directory, item.name);
      const st = await lstat(p);
      requireCondition(st.isSymbolicLink() ? links.has(path.relative(destination, p).split(path.sep).join('/')) : !st.isFile() || st.nlink === 1, 'GIT_ARCHIVE_UNSAFE');
      if (st.isDirectory()) await guard(p);
    }
  }
  await guard(destination);
  return { destination, sha, bytes, files };
}
