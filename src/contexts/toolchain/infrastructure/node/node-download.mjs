import { randomUUID } from 'node:crypto';
import { mkdir, realpath, unlink } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { inside, ownedPath } from '../../../../shared/files/owned-paths.mjs';
import { dataDir } from '../../../../shared/files/paths.mjs';
import { downloadFailure, downloadVerified } from '../../../../shared/process/downloads/download-verified.mjs';
import { openDownload, readText } from '../../../../shared/process/downloads/http-download.mjs';
import { releaseName } from './node-files.mjs';

const MAX_ARCHIVE_BYTES = 256 * 1024 * 1024;
const MAX_CHECKSUM_BYTES = 1024 * 1024;
const DOWNLOAD_FAILURES = { blocked: 'NODE_DOWNLOAD_BLOCKED', interrupted: 'NODE_DOWNLOAD_INTERRUPTED', checksum: 'NODE_CHECKSUM_MISMATCH' };
const LOOPBACK_HOSTS = ['127.0.0.1', 'localhost'];
const plain = url => !url.username && !url.password && !url.search && !url.hash;
const isLoopbackHttp = (url, allowed) => allowed && url.protocol === 'http:' && LOOPBACK_HOSTS.includes(url.hostname);

/** Corporate mirror of nodejs.org/dist (an internal artifact server), by the same variables nvm and fnm honor. */
export function nodeMirror(env = process.env, allowLoopbackHttp = false) {
  const raw = (env.NODEJS_ORG_MIRROR || env.NVM_NODEJS_ORG_MIRROR || '').trim();
  if (!raw) return null;
  let url;
  try { url = new URL(raw.endsWith('/') ? raw : `${raw}/`); } catch { throw new RunnerError('NODE_MIRROR_INVALID'); }
  requireCondition((url.protocol === 'https:' || isLoopbackHttp(url, allowLoopbackHttp)) && plain(url), 'NODE_MIRROR_INVALID');
  return url;
}

/**
 * The checksum of the archive. It always comes from nodejs.org, independent of the mirror, unless
 * MR_NODE_MIRROR_TRUST_CHECKSUMS=1 and nodejs.org is unreachable.
 */
async function publishedChecksum({ version, filename, base, mirror, request }) {
  const read = async root => readText(await openDownload(new URL(`v${version}/SHASUMS256.txt`, root).href, request), MAX_CHECKSUM_BYTES);
  const text = await read(base).catch(error => {
    if (!mirror || request.env.MR_NODE_MIRROR_TRUST_CHECKSUMS !== '1' || request.signal?.aborted) throw error;
    return read(mirror);
  });
  const matches = text.split(/\r?\n/).map(line => /^([a-f0-9]{64})\s+\*?(.+)$/.exec(line)).filter(match => match?.[2] === filename);
  requireCondition(matches.length === 1, 'TOOLCHAIN_INSTALL_FAILED');
  return matches[0][1];
}

/** Download is explicit; resolution never installs a runtime as a side effect. */
export async function downloadNodeArchive(version, { runtimeDir = path.join(dataDir, 'runtimes'), env = process.env, corporateCaFile, signal, baseUrl = 'https://nodejs.org/dist/', platform = process.platform, arch = process.arch, allowLoopbackHttp = false, onProgress, retryDelayMs = 500 } = {}) {
  requireCondition(/^\d+\.\d+\.\d+$/.test(version) && inside(path.resolve(dataDir), path.resolve(runtimeDir)), 'NODE_VERSION_UNRESOLVED');
  requireCondition(['darwin', 'linux', 'win32'].includes(platform) && ['x64', 'arm64'].includes(arch) && !(platform === 'win32' && arch !== 'x64'), 'PLATFORM_UNSUPPORTED');
  const base = new URL(baseUrl);
  requireCondition((base.origin === 'https://nodejs.org' && base.pathname === '/dist/' && plain(base)) || isLoopbackHttp(base, allowLoopbackHttp), 'TOOLCHAIN_INSTALL_FAILED');
  const mirror = nodeMirror(env, allowLoopbackHttp);
  const filename = `${releaseName(version, platform, arch)}.${platform === 'win32' ? 'zip' : 'tar.gz'}`;
  const request = { env, corporateCaFile, signal, allowLoopbackHttp };
  await mkdir(runtimeDir, { recursive: true, mode: 0o700 });
  requireCondition(await realpath(runtimeDir) === path.resolve(runtimeDir), 'TOOLCHAIN_INSTALL_FAILED');
  const destination = await ownedPath(runtimeDir, `node-${randomUUID()}.part`);
  try {
    const expectedHex = await publishedChecksum({ version, filename, base, mirror, request });
    await downloadVerified(new URL(`v${version}/${filename}`, mirror ?? base).href, { destination, expectedHex, maxBytes: MAX_ARCHIVE_BYTES, requestOptions: request, onProgress, signal, retryDelayMs,
      failureCodes: DOWNLOAD_FAILURES });
    return { archivePath: destination, filename, version };
  } catch (error) {
    await unlink(destination).catch(failure => { if (failure.code !== 'ENOENT') throw failure; });
    // Hitting the overall install deadline means the network was too slow, not that the user cancelled.
    if (signal?.aborted) throw new RunnerError(signal.reason?.name === 'TimeoutError' ? 'NODE_DOWNLOAD_INTERRUPTED' : 'TOOLCHAIN_INSTALL_FAILED');
    throw downloadFailure(error, DOWNLOAD_FAILURES);
  }
}
