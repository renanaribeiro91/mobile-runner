import { exec } from '../../../../../../shared/process/execution/child/child.mjs';
import { RunnerError, requireCondition } from '../../../../../../shared/domain/errors/errors.mjs';
import { resolveBinary } from '../../../../../../shared/process/execution/binary/resolve-binary.mjs';
import { hasIosRuntime } from '../../../environment/tools/tool-probes.mjs';
import { probeXcode, xcodeEnv } from '../../../apple/xcode.mjs';
import { XCODE_PROBLEMS } from '../../../apple/xcode.constants.mjs';
import { done } from '../../common/archive/install-archive.mjs';
import { runInstaller } from '../../common/installer/watched-installer.mjs';

const simctlFor = async options => options.xcrun ?? resolveBinary('xcrun', { extraDirs: ['/usr/bin'] });

/** Downloads the iOS platform with the Mac's own Xcode (Xcode itself is never installed by the Runner). */
export async function installIosSimulatorRuntime(options = {}) {
  requireCondition((options.platform ?? process.platform) === 'darwin', 'TOOLCHAIN_UNSUPPORTED');
  const env = xcodeEnv(options.env ?? process.env, 'en_US.UTF-8');
  const xcrun = await simctlFor(options);
  const hasRuntime = () => exec(xcrun, ['simctl', 'list', 'runtimes'], { timeout: 60000, signal: options.signal, env }).then(({ stdout }) => hasIosRuntime(stdout), () => false);
  if (await hasRuntime()) { done(options); return { id: 'ios-simulator-runtime' }; }
  const xcodebuild = options.xcodebuild ?? await resolveBinary('xcodebuild', { extraDirs: ['/usr/bin'] }).catch(() => null);
  const version = xcodebuild ? await exec(xcodebuild, ['-version'], { timeout: 60000, signal: options.signal, env }).then(({ stdout }) => /^Xcode\s+(\d+)/m.exec(stdout)?.[1] ?? '', () => null) : null;
  if (version === null) {
    // Said as the doctor says it: no Xcode, one that is not selected, or terms not accepted yet.
    const probe = await (options.probeXcode ?? probeXcode)();
    throw new RunnerError(probe.ok ? 'TOOLCHAIN_MISSING' : XCODE_PROBLEMS[probe.reason]);
  }
  // `xcodebuild -downloadPlatform` came with Xcode 15.
  requireCondition(!version || Number(version) >= 15, 'XCODE_TOO_OLD');
  try { options.onProgress?.({ step: 'platform' }); } catch {}
  // Apple's download shows neither output nor a folder that grows: no idle limit applies to it.
  await runInstaller(xcodebuild, ['-downloadPlatform', 'iOS'], { env, signal: options.signal, onProgress: options.onProgress, step: 'platform', idleMs: options.idleMs });
  requireCondition(await hasRuntime(), 'TOOLCHAIN_INSTALL_FAILED');
  done(options);
  return { id: 'ios-simulator-runtime' };
}
