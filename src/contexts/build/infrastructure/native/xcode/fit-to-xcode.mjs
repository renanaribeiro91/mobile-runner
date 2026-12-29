// @ts-check
import { xcodeToolchain } from '../../artifacts/native-inputs.mjs';
import { ONLY_COPY, SCENES_GUIDE } from './fit-to-xcode.constants.mjs';
import { adoptScenes } from './ios-scenes.mjs';
import { oldestTarget, raiseTargets } from './ios-target.mjs';

/**
 * Makes the session's copy ready for this Mac's Xcode to compile it and for the iPhone to open it, and tells what the project needed and what was done, each thing once.
 * What it returns can be called again whenever the project's own steps may have written the native project again; the person's project is never written.
 * @param {{ work: string, tell: (severity: 'info' | 'warn', code: string, message: string) => unknown, toolchain?: () => Promise<string | null>, oldest?: () => Promise<string | null> }} options
 */
export function createXcodeFit({ work, tell, toolchain = xcodeToolchain, oldest = oldestTarget }) {
  const told = new Set();
  const once = async (/** @type {'info' | 'warn'} */ severity, /** @type {string} */ code, /** @type {string} */ message) => { if (!told.has(code)) { told.add(code); await tell(severity, code, message); } };
  return async () => {
    const scenes = await adoptScenes(work, await toolchain());
    if (scenes === 'adopted') await once('info', 'IOS_SCENES_ADOPTED', `O iOS 27 só abre apps do Xcode 27 que adotam cenas (UIScene), e este projeto ainda não adota. O Runner adotou ${ONLY_COPY} Para resolver de vez no projeto, quando quiser: ${SCENES_GUIDE}.`);
    if (scenes === 'own-window') await once('warn', 'IOS_SCENES_OWED', `O iOS 27 só abre apps do Xcode 27 que adotam cenas (UIScene). Este projeto cria a própria janela no AppDelegate, então só o código dele pode adotar: ${SCENES_GUIDE}. Num iOS 26 ou mais antigo ele abre como está.`);
    const minimum = await oldest(), raised = await raiseTargets(work, minimum);
    if (raised) await once('info', 'IOS_TARGET_RAISED', `O projeto, ou uma biblioteca dele, pede iOS ${raised}, e o Xcode deste Mac só compila para iOS ${minimum} ou mais novo. O Runner usou ${minimum} ${ONLY_COPY} Para resolver de vez no projeto, quando quiser: suba o iOS mínimo dele para ${minimum}.`);
  };
}
