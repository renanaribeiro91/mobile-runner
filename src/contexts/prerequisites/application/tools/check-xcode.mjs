// @ts-check
import { errorMessages } from '../../../../shared/domain/errors/error-messages.mjs';
import { xcodeServes } from '../../../build/domain/versions/capacitor-needs.mjs';
import { asksForScenes } from '../../../build/domain/versions/ios-scenes.mjs';
import { VERSION_CASES } from '../../../build/domain/versions/version-cases.constants.mjs';
import { probeXcode } from '../../../toolchain/infrastructure/apple/xcode.mjs';
import { XCODE_PROBLEMS } from '../../../toolchain/infrastructure/apple/xcode.constants.mjs';
import { namedProjects } from '../../domain/named-projects.mjs';
import { macFix } from '../../domain/prerequisite-fixes.mjs';

/** @typedef {{ name: string, xcode?: { xcode: number } | null, scenes?: 'adoptable' | 'own-window' | null }} IosProject */

/** The projects that still have to adopt what this Xcode asks for: said once, however many they are, with the names for who opens it. It asks nothing of the person. @param {string} version @param {IosProject[]} projects */
function notReady(version, projects) {
  const owing = asksForScenes(version) ? projects.filter(project => project.scenes) : [];
  if (!owing.length) return {};
  const own = owing.filter(project => project.scenes === 'own-window').map(project => project.name), adapted = owing.filter(project => project.scenes === 'adoptable').map(project => project.name);
  return { projects: { summary: owing.length === 1 ? '1 projeto ainda não está pronto para o iOS 27' : `${owing.length} projetos ainda não estão prontos para o iOS 27`, guide: VERSION_CASES.IOS_SCENES_ADOPTED.guide,
    groups: [...(adapted.length ? [{ text: 'O Runner adapta a cópia de cada sessão; não precisa fazer nada para rodar.', names: adapted.sort() }] : []),
      ...(own.length ? [{ text: 'Só o código do projeto resolve: num iPhone com iOS 27 o app fecha ao abrir.', names: own.sort() }] : [])] } };
}

/** The Xcode the Mac really has (selected, terms accepted), with what is missing said exactly, and whether it is recent enough for the projects. @param {{ ios: IosProject[] } | Promise<{ ios: IosProject[] }>} [needs] */
export async function detectXcode(probe = probeXcode, needs = { ios: [] }) {
  const result = await probe();
  if (result.ok) {
    const { ios } = await needs, projects = notReady(result.version, ios);
    const old = ios.filter(project => !xcodeServes(result.version, project.xcode ?? null));
    const newest = Math.max(...old.map(project => project.xcode?.xcode ?? 0));
    if (old.length) return { id: 'xcode', status: 'warn', code: 'XCODE_PROJECT_VERSION', ...projects, message: `Este Mac tem o Xcode ${result.version}, e ${namedProjects(old.map(project => project.name))} ${old.length > 1 ? 'pedem' : 'pede'} o ${newest} ou mais novo. Atualize o Xcode pela App Store.`, fix: macFix('xcode') };
    return { id: 'xcode', status: 'ok', ...projects, message: `Xcode ${result.version} disponível.`, fix: macFix('xcode') };
  }
  const { reason } = /** @type {{ reason: 'MISSING' | 'NOT_SELECTED' | 'LICENSE' }} */ (result);
  return { id: 'xcode', status: 'missing', code: XCODE_PROBLEMS[reason], message: errorMessages[XCODE_PROBLEMS[reason]], fix: macFix('xcode') };
}
