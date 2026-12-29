// @ts-check
import { access } from 'node:fs/promises';
import { errorMessages } from '../../../../shared/domain/errors/error-messages.mjs';
import { installableMajor, installedJdk, servingJdk } from '../../../toolchain/infrastructure/java/jdk.mjs';
import { javaHomeMajor } from '../../../toolchain/infrastructure/java/jdk-discovery.mjs';
import { forgetToolProbes, javaProbe } from '../../../toolchain/infrastructure/environment/tools/tool-probes.mjs';
import { javaBinary } from '../../../toolchain/infrastructure/environment/tools/toolchains.mjs';
import { JDK_MAJORS } from '../../../toolchain/infrastructure/environment/tools/toolchains.constants.mjs';
import { namedProjects } from '../../domain/named-projects.mjs';
import { macFix } from '../../domain/prerequisite-fixes.mjs';

/** One criterion on every platform: the JDK the build would use (JAVA_HOME, else an installed or Runner-installed one, else `java` on PATH), checked by running it. */
export function javaItem({ javaHome, javaHomeMajor: homeMajor, installed, onPath, tooOld = 0, slow = false, absent = [] }) {
  if (slow) { const again = 'Use Verificar de novo em instantes.'; return { id: 'jdk', status: 'warn', code: 'JAVA_SLOW', message: errorMessages.JAVA_SLOW, fix: { darwin: again, win32: again, linux: again } }; }
  // A project whose Java is not here still runs: the build installs it. Said before that, with the button, so the first session does not wait for the download.
  if (absent.length && (javaHome || installed.length || onPath)) return { id: 'jdk', status: 'warn', code: 'JAVA_PROJECT_VERSION', version: String(absent[0].version), message: `${absent.map(({ version, names }) => `Falta o Java ${version}, que ${namedProjects(names)} ${names.length > 1 ? 'pedem' : 'pede'}`).join('. ')}. Ele é instalado ao lado dos que você já tem: cada projeto usa o seu e nenhum outro muda.`, fix: macFix('jdk') };
  // Older projects still build with 8 or 11: it is a warning, with the install of a recent Java offered, not a missing piece.
  if (tooOld) return { id: 'jdk', status: 'warn', message: `O Java encontrado é a versão ${tooOld}. O instalador do Android SDK e os projetos recentes precisam da 17 ou mais; projetos antigos ainda rodam com ele. Instale o Java 17 ou mais novo pelo botão desta linha.`, fix: macFix('jdk') };
  const list = installed.length ? ` Versões instaladas: ${installed.join(', ')}.` : '';
  if (javaHome && homeMajor === undefined) return { id: 'jdk', status: 'missing', code: 'PREREQ_MISSING', message: 'A pasta do Java configurada no ambiente não tem Java.', fix: macFix('jdk') };
  if (javaHome) return { id: 'jdk', status: 'ok', message: `Java definido no ambiente${homeMajor ? ` (versão ${homeMajor})` : ''}; cada projeto Android usa a versão que ele pede.${list}`, fix: macFix('jdk') };
  if (installed.length) return { id: 'jdk', status: 'ok', message: `Java instalado: versões ${installed.join(', ')}. Cada projeto Android usa a que ele pede.`, fix: macFix('jdk') };
  if (onPath) return { id: 'jdk', status: 'ok', message: 'Java encontrado neste computador; cada projeto Android usa a versão que ele pede.', fix: macFix('jdk') };
  return { id: 'jdk', status: 'missing', code: 'PREREQ_MISSING', ...(absent.length ? { version: String(absent[0].version) } : {}), message: 'Java não encontrado.', fix: macFix('jdk') };
}

/** The Java versions the projects need and this computer does not have, with who asks for each. @param {{ name: string, java?: { major: number, max: number } }[]} projects */
export async function absentJavas(projects, serving = servingJdk) {
  const wanted = /** @type {Map<number, string[]>} */ (new Map());
  await Promise.all(projects.map(async ({ name, java }) => {
    const version = java && !await serving(java) ? installableMajor(java) : null;
    if (version) wanted.set(version, [...wanted.get(version) ?? [], name]);
  }));
  return [...wanted].sort(([a], [b]) => a - b).map(([version, names]) => ({ version, names: names.sort() }));
}

/** @param {{ android: { name: string, java?: { major: number, max: number } }[] } | Promise<{ android: { name: string, java?: { major: number, max: number } }[] }>} [needs] */
export async function detectJava(probe = javaProbe, needs = { android: [] }) {
  const javaHome = process.env.JAVA_HOME;
  // The same resolver the installer uses, asked once: it runs each Java and says its version; 17 or newer is what Android needs.
  forgetToolProbes();
  const [installed, homeWorks, best, absent] = await Promise.all([
    Promise.all(JDK_MAJORS.toSorted((a, b) => b - a).map(async major => (await installedJdk(major)) ? major : null)).then(list => list.filter(Boolean)),
    javaHome ? access(javaBinary(javaHome)).then(() => true, () => false) : false,
    probe(),
    Promise.resolve(needs).then(({ android }) => absentJavas(android)),
  ]);
  const slow = Boolean(best && 'slow' in best && best.slow), found = best && 'major' in best ? best : null;
  return javaItem({ javaHome, javaHomeMajor: homeWorks ? (await javaHomeMajor(javaHome)) ?? null : undefined, installed, onPath: Boolean(found), slow, absent,
    ...(found && found.major < 17 ? { tooOld: found.major } : {}) });
}
