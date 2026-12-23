// @ts-check
import { access } from 'node:fs/promises';
import { errorMessages } from '../../../shared/domain/error-messages.mjs';
import { installedJdk, javaHomeMajor } from '../../toolchain/infrastructure/jdk.mjs';
import { forgetToolProbes, javaProbe } from '../../toolchain/infrastructure/tool-probes.mjs';
import { javaBinary } from '../../toolchain/infrastructure/toolchains.mjs';
import { macFix } from '../domain/prerequisite-fixes.mjs';

/** One criterion on every platform: the JDK the build would use (JAVA_HOME, else an installed or Runner-installed one, else `java` on PATH), checked by running it. */
export function javaItem({ javaHome, javaHomeMajor: homeMajor, installed, onPath, tooOld = 0, slow = false }) {
  if (slow) { const again = 'Use Verificar de novo em instantes.'; return { id: 'jdk', status: 'warn', code: 'JAVA_SLOW', message: errorMessages.JAVA_SLOW, fix: { darwin: again, win32: again, linux: again } }; }
  // Older projects still build with 8 or 11: it is a warning, with the install of a recent Java offered, not a missing piece.
  if (tooOld) return { id: 'jdk', status: 'warn', message: `O Java encontrado é a versão ${tooOld}. O instalador do Android SDK e os projetos recentes precisam da 17 ou mais; projetos antigos ainda rodam com ele. Instale o Java 17 ou mais novo pelo botão desta linha.`, fix: macFix('jdk') };
  const list = installed.length ? ` Versões instaladas: ${installed.join(', ')}.` : '';
  if (javaHome && homeMajor === undefined) return { id: 'jdk', status: 'missing', code: 'PREREQ_MISSING', message: 'A pasta do Java configurada no ambiente não tem Java.', fix: macFix('jdk') };
  if (javaHome) return { id: 'jdk', status: 'ok', message: `Java definido no ambiente${homeMajor ? ` (versão ${homeMajor})` : ''}; o build avisa se o projeto pedir outra versão.${list}`, fix: macFix('jdk') };
  if (installed.length) return { id: 'jdk', status: 'ok', message: `Java instalado: versões ${installed.join(', ')}. Cada projeto Android usa a que ele pede.`, fix: macFix('jdk') };
  if (onPath) return { id: 'jdk', status: 'ok', message: 'Java encontrado no PATH; o build avisa se o projeto pedir outra versão.', fix: macFix('jdk') };
  return { id: 'jdk', status: 'missing', code: 'PREREQ_MISSING', message: 'Java não encontrado.', fix: macFix('jdk') };
}

export async function detectJava(probe = javaProbe) {
  const javaHome = process.env.JAVA_HOME;
  // The same resolver the installer uses, asked once: it runs each Java and says its version; 17 or newer is what Android needs.
  forgetToolProbes();
  const [installed, homeWorks, best] = await Promise.all([
    Promise.all([21, 17, 11].map(async major => (await installedJdk(major)) ? major : null)).then(list => list.filter(Boolean)),
    javaHome ? access(javaBinary(javaHome)).then(() => true, () => false) : false,
    probe(),
  ]);
  const slow = Boolean(best && 'slow' in best && best.slow), found = best && 'major' in best ? best : null;
  return javaItem({ javaHome, javaHomeMajor: homeWorks ? (await javaHomeMajor(javaHome)) ?? null : undefined, installed, onPath: Boolean(found), slow,
    ...(found && found.major < 17 ? { tooOld: found.major } : {}) });
}
