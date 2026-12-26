// @ts-check
import { errorMessages } from '../../../../shared/domain/errors/error-messages.mjs';
import { xcodeServes } from '../../../build/domain/capacitor-needs.mjs';
import { probeXcode } from '../../../toolchain/infrastructure/apple/xcode.mjs';
import { XCODE_PROBLEMS } from '../../../toolchain/infrastructure/apple/xcode.constants.mjs';
import { macFix } from '../../domain/prerequisite-fixes.mjs';

/** The Xcode the Mac really has (selected, terms accepted), with what is missing said exactly, and whether it is recent enough for the projects. @param {{ ios: { name: string, xcode?: { xcode: number } | null }[] } | Promise<{ ios: { name: string, xcode?: { xcode: number } | null }[] }>} [needs] */
export async function detectXcode(probe = probeXcode, needs = { ios: [] }) {
  const result = await probe();
  if (result.ok) {
    const old = (await needs).ios.filter(project => !xcodeServes(result.version, project.xcode ?? null));
    if (old.length) return { id: 'xcode', status: 'warn', code: 'XCODE_PROJECT_VERSION', message: `Este Mac tem o Xcode ${result.version}, mas ${old.map(project => `${project.name} pede o ${project.xcode?.xcode} ou mais novo`).join('; ')}. Atualize o Xcode pela App Store.`, fix: macFix('xcode') };
    return { id: 'xcode', status: 'ok', message: `Xcode ${result.version} disponível.`, fix: macFix('xcode') };
  }
  const { reason } = /** @type {{ reason: 'MISSING' | 'NOT_SELECTED' | 'LICENSE' }} */ (result);
  return { id: 'xcode', status: 'missing', code: XCODE_PROBLEMS[reason], message: errorMessages[XCODE_PROBLEMS[reason]], fix: macFix('xcode') };
}
