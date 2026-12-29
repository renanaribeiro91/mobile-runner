import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { commandText } from '../../../../../../shared/domain/sessions/pipeline/command-arguments.mjs';
import { redactableValues } from '../../../../../../shared/text/diagnostics/build-diagnostics.mjs';
import { propertyCredentialValues } from '../../../../../../shared/text/secrets/sanitize.mjs';
import { sessionLogStore } from '../../../../../observation/infrastructure/logs/storage/store/shared-log-stores.mjs';
import { angularCliPath } from '../../../../../toolchain/infrastructure/web/angular-cli.mjs';
import { installMissingJdk } from '../../../../../toolchain/infrastructure/install/common/jdk/install-jdk.mjs';
import { withLoginEnv } from '../../../../../toolchain/infrastructure/environment/login/login-env.mjs';
import { createRepairPolicy } from '../../../../domain/native-repair.mjs';
import { chooseJdk } from '../../projects/java-requirement.mjs';
import { freeOrUnknown, gradleCommand, podStep, prepareCompile, xcodeCommand } from './native-compile.mjs';
import { nativeEnv } from './native-env.mjs';
import { runNativeStep } from '../steps/native-step-run.mjs';
import { nativeSteps } from '../steps/native-steps.mjs';
import { createXcodeFit } from '../../xcode/fit-to-xcode.mjs';
import { carryNativeProject } from '../../branch/local-files.mjs';
import { curlStallGuard } from '../repair/pod-download.mjs';
import { CREDENTIAL_FILES } from './native-build.constants.mjs';

/** Loaded when needed: the installer imports this module too. */
const defaultInstallBeautifier = async options => (await import('../../../../../toolchain/infrastructure/install/apple/xcode/install-xcbeautify.mjs')).installXcbeautify(options);

/** What the log must never show. The project's property files reach the copy whole, and what the app keeps in them as a credential cannot leave in a log, an event or a dump; `learn` reads them again after they change. */
function buildSecrets(work, env) {
  const values = [];
  return { values, async learn() {
    const texts = await Promise.all(CREDENTIAL_FILES.map(name => readFile(path.join(work, 'android', name), 'utf8').catch(() => '')));
    values.splice(0, values.length, ...new Set([...redactableValues(env), ...texts.flatMap(propertyCredentialValues)].sort((a, b) => b.length - a.length)));
  } };
}

async function applyJdk(work, childEnv, log, install) {
  const { home, needed, major, given } = await chooseJdk(work, childEnv, { install });
  if (!home) return;
  if (!given) childEnv.JAVA_HOME = home;
  if (major && major < needed) await log('warn', 'JDK_FALLBACK', `Este projeto precisa do Java ${needed}, que não está neste computador e não pôde ser instalado agora; usando o Java ${major}. Se o build falhar, instale o Java ${needed} em Ajustes.`);
  else if (major) await log('info', 'JDK_CHOSEN', `Java ${major} neste build, como o projeto pede. Os outros projetos continuam com o deles.`);
}

/** Runs every step in the isolated workspace; the first non-zero exit fails the build with its step. */
export async function runNativeBuild({ freeBytes = freeOrUnknown, sessionRoot, sessionId, work, platform, stage, flavorByStage = {}, profile, nodePath, npmCliPath, env = {}, signal, fitToXcode, onStep, beforeCompile, physicalDevice = false, signingTeam = async () => null, idleMs = 45 * 60000, localSource, loginEnv = withLoginEnv, installBeautifier = defaultInstallBeautifier, installJava = installMissingJdk }) {
  const steps = await nativeSteps({ work, platform, profile, physicalDevice });
  const source = await loginEnv();
  const childEnv = nativeEnv({ nodePath, env, source });
  if (platform === 'ios') Object.assign(childEnv, await curlStallGuard(path.join(sessionRoot, 'curl-home')));
  const secrets = buildSecrets(work, env);
  await secrets.learn();
  const logStore = sessionLogStore({ sessionRoot, sessionId });
  const log = (severity, code, message) => logStore.append({ channel: 'runner', severity, code, message, ts: new Date().toISOString() });
  // xcbeautify only formats what is shown. It is fetched while the earlier steps run; when it is not there by the time xcodebuild starts (no network, blocked), the log is shown as xcodebuild prints it.
  let beautifier = null;
  if (platform === 'ios') installBeautifier({ signal }).then(file => { beautifier = file ? { file, args: ['--disable-colored-output', '--disable-logging', '--preserve-unbeautified'] } : null; }, () => {});
  if (platform === 'android') await applyJdk(work, childEnv, log, installJava);
  const repairs = [];
  let variant;
  const job = { work, platform, stage, flavorByStage, profile, physicalDevice, signingTeam, localSource, env, childEnv, freeBytes, beforeCompile, learnSecrets: secrets.learn, sessionRoot, nodePath, npmCliPath,
    cliPath: () => angularCliPath(work, sessionRoot), ciGiven: source.CI !== undefined || env.CI !== undefined, secretValues: secrets.values, logStore, log, signal, idleMs, beautifier: () => beautifier, policy: createRepairPolicy(), repairs, fitToXcode: fitToXcode ?? createXcodeFit({ work, tell: log }) };
  try {
    if (localSource && await carryNativeProject({ from: localSource, to: work, platform }).catch(() => 0)) await log('info', 'NATIVE_PROJECT_LOCAL', `O projeto nativo ${platform === 'ios' ? 'do iPhone' : 'do Android'} da sua pasta foi usado como ponto de partida, como no ${platform === 'ios' ? 'Xcode' : 'Android Studio'}.`);
    for (const [index, declared] of steps.entries()) {
      signal?.throwIfAborted();
      const step = declared.podInstall ? await podStep(work) : declared;
      if (!step) continue;
      let { argv } = step;
      if (step.gradle || step.xcode) await prepareCompile(step, job);
      if (step.gradle) ({ argv, variant } = await gradleCommand(argv, job));
      if (step.xcode) argv = await xcodeCommand(argv, job);
      const label = commandText(argv);
      await onStep?.({ index, total: steps.length, label });
      await log('info', 'NATIVE_STEP', `Passo ${index + 1} de ${steps.length}: ${label}`);
      await runNativeStep(argv, { ...job, step, number: index + 1, label });
    }
  } finally { await logStore.close(); }
  return { steps: steps.length, repairs, ...(variant ? { variant } : {}) };
}
