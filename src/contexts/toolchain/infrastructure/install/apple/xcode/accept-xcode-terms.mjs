import { RunnerError, requireCondition } from '../../../../../../shared/domain/errors/errors.mjs';
import { exec } from '../../../../../../shared/process/execution/child/child.mjs';
import { toolFailure } from '../../../../../../shared/process/failures/tool-failure.mjs';
import { probeXcode, xcodeEnv } from '../../../apple/xcode.mjs';
import { XCODE_PROBLEMS } from '../../../apple/xcode.constants.mjs';
import { done } from '../../common/archive/install-archive.mjs';
import { ACCEPT_TERMS_SCRIPT } from './accept-xcode-terms.constants.mjs';

/**
 * Records in macOS that the person accepted Xcode's terms, which they read and accepted in the window, and finishes what Xcode prepares on its first opening.
 * Apple asks for an administrator: macOS shows its own password dialog and the Runner never sees the password.
 */
export async function acceptXcodeTerms({ acceptLicenses, platform = process.platform, env = process.env, run = exec, probe = probeXcode, signal, onProgress } = {}) {
  requireCondition(platform === 'darwin', 'TOOLCHAIN_UNSUPPORTED');
  requireCondition(acceptLicenses === true, 'XCODE_TERMS_NOT_ACCEPTED');
  const before = await probe();
  requireCondition(before.ok || before.reason === 'LICENSE', XCODE_PROBLEMS[before.reason]);
  const folder = env.DEVELOPER_DIR || (await run('/usr/bin/xcode-select', ['-p'], { timeout: 15000, signal, env: xcodeEnv(env) })).stdout.trim();
  try { onProgress?.({ step: 'password' }); } catch {}
  await run('/usr/bin/osascript', ['-e', ACCEPT_TERMS_SCRIPT, folder], { signal, env: xcodeEnv(env) }).catch(error => {
    if (/-128\b/.test(`${error?.stderr ?? ''}`)) throw new RunnerError('XCODE_TERMS_NOT_ACCEPTED');
    throw toolFailure('TOOLCHAIN_INSTALL_FAILED', error, 'Xcode');
  });
  requireCondition((await probe()).ok, 'XCODE_LICENSE_REQUIRED');
  done({ onProgress });
  return { id: 'xcode-terms' };
}
