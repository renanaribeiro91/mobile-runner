import { readdir } from 'node:fs/promises';
import { requireCondition } from '../../../../../../shared/domain/errors/errors.mjs';
import { exec } from '../../../../../../shared/process/execution/child/child.mjs';
import { toolFailure } from '../../../../../../shared/process/failures/tool-failure.mjs';
import { STORE_PAGE } from './install-xcode.constants.mjs';

/** `store` goes to the App Store page even with an Xcode here: it is where its new version comes from. Apple only hands Xcode out through the person's own account: the Runner opens its App Store page, or the Xcode already here (its terms, its accounts), and the person finishes there. */
export async function openXcode({ store = false, platform = process.platform, run = args => exec('/usr/bin/open', args, { timeout: 15000 }), apps = () => readdir('/Applications').catch(() => []) } = {}) {
  requireCondition(platform === 'darwin', 'TOOLCHAIN_UNSUPPORTED');
  const app = store ? undefined : (await apps()).filter(name => /^Xcode.*\.app$/.test(name)).sort((a, b) => a.length - b.length)[0];
  await run(app ? ['-a', `/Applications/${app}`] : [STORE_PAGE]).catch(error => { throw toolFailure('TOOLCHAIN_INSTALL_FAILED', error, 'Xcode'); });
  return { id: 'xcode', pending: true };
}
