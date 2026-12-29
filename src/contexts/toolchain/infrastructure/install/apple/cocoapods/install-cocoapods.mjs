import { exec } from '../../../../../../shared/process/execution/child/child.mjs';
import { chmod, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../../../shared/domain/errors/errors.mjs';
import { resolveBinary } from '../../../../../../shared/process/execution/binary/resolve-binary.mjs';
import { runIdle } from '../../../../../../shared/process/execution/idle/run-idle.mjs';
import { networkFailureOf } from '../../../../../../shared/process/failures/network-failure.mjs';
import { toolFailure } from '../../../../../../shared/process/failures/tool-failure.mjs';
import { managedCocoaPodsDir, toolchainRoot } from '../../../environment/tools/toolchains.mjs';
import { cancelledOr, requestContext } from '../../common/archive/download.mjs';
import { done } from '../../common/archive/install-archive.mjs';
import { ownedRoot } from '../../common/archive/owned-folder.mjs';
import { BUNDLE_IDLE_MS, COCOAPODS_VERSION, MAC_RUBY_DIRS } from './install-cocoapods.constants.mjs';

const shellQuote = value => `'${value.replaceAll("'", "'\\''")}'`;

/**
 * Installs CocoaPods with the Mac's own Ruby and Bundler into dataDir (no sudo, no shell profile); `pod` is a wrapper that
 * carries its bundle. The system Ruby (2.6) cannot take the newest ffi and nap, and ActiveSupport 6.1 breaks on concurrent-ruby 1.3.5: hence the upper bounds.
 */
export async function installCocoaPods({ version = COCOAPODS_VERSION, ...options } = {}) {
  requireCondition((options.platform ?? process.platform) === 'darwin', 'TOOLCHAIN_UNSUPPORTED');
  requireCondition(/^\d+\.\d+\.\d+$/.test(version), 'CONFIG_INVALID');
  const home = options.home ?? managedCocoaPodsDir, root = options.root ?? toolchainRoot, pod = path.join(home, 'bin/pod'), libexec = path.join(home, 'libexec');
  // The Xcode the Runner chose is the one its tools are built and run with.
  const chosen = process.env.DEVELOPER_DIR ? { DEVELOPER_DIR: process.env.DEVELOPER_DIR } : {};
  const works = () => exec(pod, ['--version'], { timeout: 60000, signal: options.signal, env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', LANG: 'en_US.UTF-8', ...chosen } }).then(() => true, () => false);
  if (await works()) { done(options); return { id: 'cocoapods', home }; }
  const [ruby, bundle] = await Promise.all(['ruby', 'bundle'].map(name => options[name] ?? resolveBinary(name, { extraDirs: MAC_RUBY_DIRS, env: { PATH: '' } })));
  await ownedRoot(root);
  await rm(home, { recursive: true, force: true });
  await mkdir(path.join(home, 'bin'), { recursive: true, mode: 0o700 });
  const { corporateCaFile } = await requestContext(options);
  const bundleEnv = { BUNDLE_GEMFILE: path.join(home, 'Gemfile'), BUNDLE_PATH: path.join(home, 'vendor'), LANG: 'en_US.UTF-8' };
  const env = { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', ...chosen, ...bundleEnv, ...(corporateCaFile ? { SSL_CERT_FILE: corporateCaFile } : {}) };
  for (const name of ['HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy']) if (process.env[name]) env[name] = process.env[name];
  try { options.onProgress?.({ step: 'gems' }); } catch {}
  try {
    await writeFile(path.join(home, 'Gemfile'), `source 'https://rubygems.org'\ngem 'cocoapods', '${version}'\ngem 'ffi', '< 1.17'\ngem 'nap', '< 1.2'\ngem 'concurrent-ruby', '< 1.3.5'\n`, { mode: 0o600 });
    // No total limit: bundler writes a line for every gem it fetches or builds; only silence for `idleMs` means it is stuck.
    await runIdle(bundle, ['install', '--jobs', '4', '--no-cache', '--binstubs', libexec], { cwd: home, env, signal: options.signal, idleMs: options.idleMs ?? BUNDLE_IDLE_MS });
    await writeFile(pod, `#!/bin/sh\nexport BUNDLE_GEMFILE=${shellQuote(bundleEnv.BUNDLE_GEMFILE)} BUNDLE_PATH=${shellQuote(bundleEnv.BUNDLE_PATH)} LANG="\${LANG:-en_US.UTF-8}"\nexec ${shellQuote(ruby)} ${shellQuote(path.join(libexec, 'pod'))} "$@"\n`, { mode: 0o755 });
    await chmod(pod, 0o755);
    try { options.onProgress?.({ step: 'verify' }); } catch {}
    requireCondition(await works(), 'TOOLCHAIN_INSTALL_FAILED');
  } catch (error) {
    await rm(home, { recursive: true, force: true });
    if (options.signal?.aborted) throw cancelledOr(error, options.signal);
    if (error?.idle || error?.ceiling) throw new RunnerError('TOOLCHAIN_DOWNLOAD_INTERRUPTED');
    const network = networkFailureOf(`${error.stderr ?? ''}`);
    throw toolFailure(network === 'certificate' ? 'TOOLCHAIN_DOWNLOAD_CERTIFICATE' : network ? 'TOOLCHAIN_DOWNLOAD_INTERRUPTED' : 'TOOLCHAIN_INSTALL_FAILED', error, 'CocoaPods');
  }
  done(options);
  return { id: 'cocoapods', home };
}
