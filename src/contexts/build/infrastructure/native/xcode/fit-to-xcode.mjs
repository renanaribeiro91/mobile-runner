// @ts-check
import { xcodeToolchain } from '../../artifacts/native-inputs.mjs';
import { adoptScenes } from './ios-scenes.mjs';
import { oldestTarget, raiseTargets } from './ios-target.mjs';

/** What the session's copy needs for this Mac's Xcode to compile it and for the iPhone to open it. Safe to repeat; the person's project is never written. @param {string} work */
export async function fitToXcode(work, { toolchain = xcodeToolchain, oldest = oldestTarget } = {}) {
  await adoptScenes(work, await toolchain());
  await raiseTargets(work, await oldest());
}
