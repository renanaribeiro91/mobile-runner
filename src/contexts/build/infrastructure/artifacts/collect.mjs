import { execFile } from '../../../../shared/process/child.mjs';
import { createHash } from 'node:crypto';
import { cp, lstat, readdir, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { RunnerError, requireCondition } from '../../../../shared/domain/errors.mjs';
import { fileHash } from '../../../source/infrastructure/snapshot.mjs';
import { resolveBinary } from '../../../../shared/process/resolve-binary.mjs';
import { ownedPath, privateDirectory, writePrivate } from '../../../../shared/files/owned-paths.mjs';
import { androidSdkPath, androidTool } from '../../../toolchain/infrastructure/android-sdk.mjs';
import { DERIVED_DATA } from '../native-build.mjs';

const exec = promisify(execFile);
const KINDS = { android: ['.apk', '.aab'], ios: ['.app', '.ipa'] };
const SKIP = new Set(['node_modules', '.git', 'Pods', 'intermediates', 'tmp', 'generated', 'SourcePackages']);

// Walks the build outputs only (bounded depth); never follows symlinks out of the workspace.
async function walk(dir, kinds, depth, found) {
  if (depth < 0) return;
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (entry.isSymbolicLink() || SKIP.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    const ext = path.extname(entry.name);
    if (kinds.includes(ext) && (entry.isFile() || (ext === '.app' && entry.isDirectory() && /-iphone(?:simulator|os)$/.test(path.basename(dir))))) {
      found.push({ file: full, ext, mtimeMs: (await stat(full)).mtimeMs });
    } else if (entry.isDirectory() && ext !== '.app') await walk(full, kinds, depth - 1, found);
  }
}

/** Gradle writes `output-metadata.json` beside each APK, naming the variant (and application id) it was built for. */
const builtVariantOf = async file => {
  try { return JSON.parse(await readFile(path.join(path.dirname(file), 'output-metadata.json'), 'utf8')).variantName; } catch { return undefined; }
};

/** Newest artifact produced at or after `since` (this run), never a stale file from the checkout. With `variant` (the Gradle variant the Runner compiled, e.g. `brandDebug`), the APK Gradle recorded for that variant comes before any other, newer or not. */
export async function findArtifact(work, platform, { since = 0, prefer, variant } = {}) {
  const found = [];
  for (const base of platform === 'android' ? ['android'] : ['ios', DERIVED_DATA]) await walk(path.join(work, base), KINDS[platform], 12, found);
  const fresh = found.filter(item => item.mtimeMs >= since - 1000);
  if (variant) for (const item of fresh) item.built = item.ext === '.apk' && await builtVariantOf(item.file) === variant;
  fresh.sort((a, b) => Number(b.built ?? 0) - Number(a.built ?? 0) || (prefer && a.ext === prefer ? -1 : 0) - (prefer && b.ext === prefer ? -1 : 0) || b.mtimeMs - a.mtimeMs);
  requireCondition(fresh.length, 'ARTIFACT_NOT_FOUND');
  return fresh[0];
}

// A .app bundle is a directory: its digest is a hash over sorted relative paths and file hashes.
async function treeHash(root) {
  const hash = createHash('sha256'); let bytes = 0;
  async function visit(dir) {
    for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await visit(full);
      else if (entry.isFile()) { bytes += (await lstat(full)).size; hash.update(`${path.relative(root, full)}\0${await fileHash(full)}\n`); }
    }
  }
  await visit(root);
  return { sha256: hash.digest('hex'), bytes };
}

export const artifactDigest = async (file, kind) => kind === 'app' ? treeHash(file) : { sha256: await fileHash(file), bytes: (await stat(file)).size };

const APP_ID = /^[A-Za-z][\w]*(?:\.[A-Za-z][\w]*)+$/;

/** The id Gradle itself recorded for the APK it wrote (flavor and applicationIdSuffix already applied), for when aapt2 cannot read the file. */
async function builtAppId(source) {
  try {
    const metadata = JSON.parse(await readFile(path.join(path.dirname(source), 'output-metadata.json'), 'utf8'));
    const wrote = (metadata.elements ?? []).some(element => element?.outputFile === path.basename(source)) || (metadata.elements ?? []).length === 1;
    return wrote && typeof metadata.applicationId === 'string' && APP_ID.test(metadata.applicationId) ? metadata.applicationId : null;
  } catch { return null; }
}

async function appIdOf(file, ext, source = file) {
  try {
    if (ext === '.apk') {
      const read = await exec(await androidTool('aapt2'), ['dump', 'packagename', file], { timeout: 30000 }).then(({ stdout }) => stdout.trim(), () => '');
      return APP_ID.test(read) ? read : await builtAppId(source);
    }
    if (ext === '.app') {
      const out = await exec(await resolveBinary('plutil'), ['-extract', 'CFBundleIdentifier', 'raw', path.join(file, 'Info.plist')], { timeout: 10000 });
      return out.stdout.trim();
    }
  } catch { /* An unreadable id is reported as null, not guessed. */ }
  return null;
}

// apksigner says whether the APK is signed and with which certificate; unsigned is a fact, not a failure.
async function signatureOf(file, ext) {
  // Simulator .app bundles are signed ad hoc; codesign states what the bundle really has.
  if (ext === '.app') {
    try { await exec(await resolveBinary('codesign'), ['--verify', '--deep', '--strict', file], { timeout: 60000 }); return { status: 'SIGNED' }; }
    catch (error) { return { status: /not signed at all/.test(String(error.stderr)) ? 'UNSIGNED' : 'UNSIGNED_OR_INVALID' }; }
  }
  if (ext !== '.apk') return { status: 'NOT_CHECKED' };
  const sdk = androidSdkPath();
  const versions = (await readdir(path.join(sdk, 'build-tools')).catch(() => [])).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  for (const version of versions) {
    let tool;
    try { tool = await resolveBinary('apksigner', { extraDirs: [path.join(sdk, 'build-tools', version)], env: { PATH: '' } }); } catch { continue; }
    try {
      const { stdout } = await exec(tool, ['verify', '--print-certs', file], { timeout: 60000, maxBuffer: 1024 * 1024 });
      return { status: 'SIGNED', debug: /CN=Android Debug/.test(stdout), certificateSha256: stdout.match(/certificate SHA-256 digest: ([a-f0-9]{64})/)?.[1] ?? null };
    } catch { return { status: 'UNSIGNED_OR_INVALID' }; }
  }
  return { status: 'NOT_CHECKED' };
}

// Xcode names the bundle after the product name, which may contain spaces ("My App.app").
export const safeArtifactName = name => /^[\w.@+-](?:[\w.@+ -]{0,198}[\w.@+-])?$/.test(name);

/**
 * Copies the run's artifact out of the (disposable) workspace into
 * <dataDir>/artifacts/<sessionId>/ and writes a receipt binding it to the commit and plan.
 */
export async function collectArtifact({ root, sessionId, work, platform, since, prefer, variant, provenance }) {
  const artifact = await findArtifact(work, platform, { since, prefer, variant });
  const name = path.basename(artifact.file);
  requireCondition(safeArtifactName(name), 'ARTIFACT_NOT_FOUND');
  await privateDirectory(root, `artifacts/${sessionId}`);
  const destination = await ownedPath(root, `artifacts/${sessionId}/${name}`);
  // A session rebuilds when the Mac's address changes: the new build replaces the one it collected before.
  await rm(destination, { recursive: true, force: true });
  await cp(artifact.file, destination, { recursive: true, errorOnExist: true, force: false });
  const [digest, sourceDigest] = await Promise.all([artifactDigest(destination, artifact.ext.slice(1)),
    artifact.ext === '.app' ? treeHash(artifact.file).then(tree => tree.sha256) : fileHash(artifact.file)]);
  if (sourceDigest !== digest.sha256) throw new RunnerError('NATIVE_ARTIFACT_MISMATCH');
  const receipt = { schemaVersion: 1, sessionId, platform, file: destination, kind: artifact.ext.slice(1), ...digest,
    appId: await appIdOf(destination, artifact.ext, artifact.file), signature: await signatureOf(destination, artifact.ext),
    builtAt: new Date(artifact.mtimeMs).toISOString(), ...provenance };
  await rm(await ownedPath(root, `artifacts/${sessionId}/receipt.json`), { force: true });
  await writePrivate(root, `artifacts/${sessionId}/receipt.json`, JSON.stringify(receipt, null, 2));
  return receipt;
}

export async function readReceipt(root, sessionId) {
  requireCondition(typeof sessionId === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,90}$/.test(sessionId), 'ARTIFACT_RECEIPT_INVALID');
  let receipt;
  try {
    receipt = JSON.parse(await readFile(await ownedPath(root, `artifacts/${sessionId}/receipt.json`, { existing: true }), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') throw new RunnerError('ARTIFACT_NOT_FOUND');
    if (error instanceof SyntaxError) throw new RunnerError('ARTIFACT_RECEIPT_INVALID');
    throw error;
  }
  requireCondition(receipt?.schemaVersion === 1 && receipt.sessionId === sessionId &&
    ['apk', 'aab', 'app', 'ipa'].includes(receipt.kind) && typeof receipt.file === 'string' &&
    path.isAbsolute(receipt.file) && /^[a-f0-9]{64}$/.test(receipt.sha256) &&
    Number.isSafeInteger(receipt.bytes) && receipt.bytes >= 0, 'ARTIFACT_RECEIPT_INVALID');
  const directory = await ownedPath(root, `artifacts/${sessionId}`, { existing: true });
  // Receipt contents are mutable local data: never send an arbitrary path to Electron/Finder.
  requireCondition(path.dirname(receipt.file) === directory && path.extname(receipt.file) === `.${receipt.kind}`, 'ARTIFACT_RECEIPT_INVALID');
  let file, info;
  try {
    file = await ownedPath(directory, path.basename(receipt.file), { existing: true });
    info = await lstat(file);
  } catch (error) {
    if (error.code === 'ENOENT') throw new RunnerError('ARTIFACT_NOT_FOUND');
    throw error;
  }
  requireCondition(receipt.kind === 'app' ? info.isDirectory() : info.isFile(), 'ARTIFACT_RECEIPT_INVALID');
  const actual = receipt.kind === 'app' ? await treeHash(file) : { sha256: await fileHash(file), bytes: info.size };
  requireCondition(actual.sha256 === receipt.sha256 && actual.bytes === receipt.bytes, 'ARTIFACT_TAMPERED');
  return receipt;
}
