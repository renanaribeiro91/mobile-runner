import { exec } from '../../../../../../shared/process/execution/child/child.mjs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../../../shared/domain/errors/errors.mjs';
import { rename } from '../../../../../../shared/files/content/raw-fs.mjs';
import { runIdle } from '../../../../../../shared/process/execution/idle/run-idle.mjs';
import { networkFailureOf } from '../../../../../../shared/process/failures/network-failure.mjs';
import { toolFailure } from '../../../../../../shared/process/failures/tool-failure.mjs';
import { managedCocoaPodsDir, toolchainRoot } from '../../../environment/tools/toolchains.mjs';
import { cancelledOr, requestContext } from '../../common/archive/download.mjs';
import { done, installArchive } from '../../common/archive/install-archive.mjs';
import { COCOAPODS_VERSION, GEMS_IDLE_MS, RUBY, RUBY_VERSION } from './install-cocoapods.constants.mjs';

const shellQuote = value => `'${value.replaceAll("'", "'\\''")}'`;

/**
 * Installs CocoaPods with a Ruby of its own into dataDir (no sudo, no shell profile, nothing of the Mac's Ruby or of the person's): `pod` is a wrapper that
 * runs it apart from the gems and options of whoever calls it.
 */
export async function installCocoaPods({ version = COCOAPODS_VERSION, ...options } = {}) {
  requireCondition((options.platform ?? process.platform) === 'darwin', 'TOOLCHAIN_UNSUPPORTED');
  requireCondition(/^\d+\.\d+\.\d+$/.test(version), 'CONFIG_INVALID');
  const home = options.home ?? managedCocoaPodsDir, root = options.root ?? toolchainRoot, pod = path.join(home, 'bin/pod');
  const bin = path.join(home, 'ruby/bin'), ruby = path.join(bin, 'ruby');
  const env = { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', LANG: 'en_US.UTF-8' };
  // typhoeus is what downloads the pods and opens the compiled gems, which `--version` alone never touches.
  const works = () => exec(ruby, ['-rtyphoeus', '-e', '0'], { timeout: 60000, signal: options.signal, env })
    .then(() => exec(pod, ['--version'], { timeout: 60000, signal: options.signal, env })).then(() => true, () => false);
  if (await works()) { done(options); return { id: 'cocoapods', home }; }
  const pinned = RUBY[options.arch ?? process.arch];
  requireCondition(pinned, 'TOOLCHAIN_UNSUPPORTED');
  let replaced = false;
  try {
    await installArchive({ url: options.url ?? pinned.url, expectedHex: options.sha256 ?? pinned.sha256, root, entry: 'portable-ruby', lock: 'cocoapods', options,
      async place(extracted) {
        replaced = true;
        await rm(home, { recursive: true, force: true });
        await mkdir(path.dirname(pod), { recursive: true, mode: 0o700 });
        await rename(path.join(extracted, RUBY_VERSION), path.join(home, 'ruby'));
      } });
    try { options.onProgress?.({ step: 'gems' }); } catch {}
    const { corporateCaFile } = await requestContext(options);
    const proxies = Object.fromEntries(['HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy'].filter(name => process.env[name]).map(name => [name, process.env[name]]));
    // No total limit: RubyGems writes a line for every gem it installs; only silence for `idleMs` means it is stuck.
    await runIdle(ruby, [path.join(bin, 'gem'), 'install', 'cocoapods', '-v', version, '--no-document', '--norc'], { cwd: home, env: { ...env, ...proxies, ...(corporateCaFile ? { SSL_CERT_FILE: corporateCaFile } : {}) },
      signal: options.signal, idleMs: options.idleMs ?? GEMS_IDLE_MS });
    await writeFile(pod, `#!/bin/sh\nunset RUBYOPT RUBYLIB GEM_HOME GEM_PATH BUNDLE_GEMFILE\nexport LANG="\${LANG:-en_US.UTF-8}"\nexec ${shellQuote(ruby)} ${shellQuote(path.join(bin, 'pod'))} "$@"\n`, { mode: 0o755 });
    try { options.onProgress?.({ step: 'verify' }); } catch {}
    requireCondition(await works(), 'TOOLCHAIN_INSTALL_FAILED');
  } catch (error) {
    // A download that failed took nothing away: what was there stays.
    if (replaced) await rm(home, { recursive: true, force: true });
    if (options.signal?.aborted) throw cancelledOr(error, options.signal);
    if (error?.idle || error?.ceiling) throw new RunnerError('TOOLCHAIN_DOWNLOAD_INTERRUPTED');
    const network = networkFailureOf(`${error.stderr ?? ''}`);
    throw toolFailure(network === 'certificate' ? 'TOOLCHAIN_DOWNLOAD_CERTIFICATE' : network ? 'TOOLCHAIN_DOWNLOAD_INTERRUPTED' : 'TOOLCHAIN_INSTALL_FAILED', error, 'CocoaPods');
  }
  done(options);
  return { id: 'cocoapods', home };
}
