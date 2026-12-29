// @ts-check
import { versionNote } from '../../../domain/versions/version-cases.mjs';
import { xcodeToolchain } from '../../artifacts/native-inputs.mjs';
import { adoptScenes } from './ios-scenes.mjs';
import { oldestTarget, raiseTargets } from './ios-target.mjs';

/**
 * Makes the session's copy ready for this Mac's Xcode to compile it and for the iPhone to open it, and tells what the project needed and what was done, each thing once.
 * What it returns can be called again whenever the project's own steps may have written the native project again; the person's project is never written.
 * @param {{ work: string, tell: (severity: 'info' | 'warn', code: string, message: string) => unknown, toolchain?: () => Promise<string | null>, oldest?: () => Promise<string | null> }} options
 */
export function createXcodeFit({ work, tell, toolchain = xcodeToolchain, oldest = oldestTarget }) {
  const told = new Set();
  const once = async (/** @type {string} */ code, /** @type {any} */ facts) => { if (!told.has(code)) { told.add(code); await tell(...versionNote(code, facts)); } };
  return async () => {
    const scenes = await adoptScenes(work, await toolchain());
    if (scenes) await once(scenes === 'adopted' ? 'IOS_SCENES_ADOPTED' : 'IOS_SCENES_OWED');
    const minimum = await oldest(), found = await raiseTargets(work, minimum);
    if (found) await once('IOS_TARGET_RAISED', { found, minimum });
  };
}
