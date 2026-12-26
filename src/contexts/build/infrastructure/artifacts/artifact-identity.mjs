import { exec } from '../../../../shared/process/execution/child/child.mjs';
import { createHash } from 'node:crypto';
import { lstat, readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileHash } from '../../../../shared/files/content/file-hash.mjs';
import { resolveBinary } from '../../../../shared/process/execution/binary/resolve-binary.mjs';
import { androidSdkPath, androidTool } from '../../../toolchain/infrastructure/android/android-sdk.mjs';
import { APP_ID } from './collect.constants.mjs';

// A .app bundle is a directory: its digest is a hash over sorted relative paths and file hashes.
export async function treeHash(root) {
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

/** The id Gradle itself recorded for the APK it wrote (flavor and applicationIdSuffix already applied), for when aapt2 is not here or cannot read the file. */
async function builtAppId(source) {
  try {
    const metadata = JSON.parse(await readFile(path.join(path.dirname(source), 'output-metadata.json'), 'utf8'));
    const wrote = (metadata.elements ?? []).some(element => element?.outputFile === path.basename(source)) || (metadata.elements ?? []).length === 1;
    return wrote && typeof metadata.applicationId === 'string' && APP_ID.test(metadata.applicationId) ? metadata.applicationId : null;
  } catch { return null; }
}

export async function appIdOf(file, ext, source = file) {
  try {
    if (ext === '.apk') {
      const read = await androidTool('aapt2').then(aapt2 => exec(aapt2, ['dump', 'packagename', file], { timeout: 30000 })).then(({ stdout }) => stdout.trim(), () => '');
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
export async function signatureOf(file, ext) {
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
