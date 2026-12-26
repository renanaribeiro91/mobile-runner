import { exec } from '../../../../../../shared/process/execution/child/child.mjs';
import { requireCondition } from '../../../../../../shared/domain/errors/errors.mjs';
import { resolveBinary } from '../../../../../../shared/process/execution/binary/resolve-binary.mjs';
import { toolFailure } from '../../../../../../shared/process/failures/tool-failure.mjs';
import { cancelledOr } from '../archive/download.mjs';
import { done } from '../archive/install-archive.mjs';

/** On the Mac, opens Apple's own installer for the command-line tools (which carry Git); it finishes outside the Runner. */
export async function installGit(options = {}) {
  requireCondition((options.platform ?? process.platform) === 'darwin', 'TOOLCHAIN_UNSUPPORTED');
  const xcodeSelect = options.xcodeSelect ?? await resolveBinary('xcode-select', { extraDirs: ['/usr/bin'] });
  const env = { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', LANG: 'en_US.UTF-8' };
  // `git` on a Mac without the tools is a stub that opens the installer by itself, so the tools are checked first.
  const ready = await exec(xcodeSelect, ['-p'], { timeout: 30000, signal: options.signal, env })
    .then(async () => exec(options.git ?? await resolveBinary('git', { extraDirs: ['/usr/bin'] }), ['--version'], { timeout: 30000, signal: options.signal, env })).then(() => true, () => false);
  if (ready) { done(options); return { id: 'git' }; }
  try { options.onProgress?.({ step: 'system-installer' }); } catch {}
  await exec(xcodeSelect, ['--install'], { timeout: 30000, signal: options.signal, env }).catch(error => {
    if (options.signal?.aborted) throw cancelledOr(error, options.signal);
    if (!/already (?:requested|installed)|install requested/i.test(`${error.stderr ?? ''}${error.stdout ?? ''}`)) throw toolFailure('TOOLCHAIN_INSTALL_FAILED', error, 'Ferramentas de linha de comando');
  });
  return { id: 'git', pending: true };
}
