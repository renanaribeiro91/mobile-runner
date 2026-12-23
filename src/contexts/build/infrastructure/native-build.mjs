import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError } from '../../../shared/domain/errors.mjs';
import { commandText, defaultNativeSteps } from '../../../shared/domain/pipeline.mjs';
import { DISK_FULL_OUTPUT, freeBytesOf as freeBytesProbe } from '../../../shared/files/disk-free.mjs';
import { ownedPath } from '../../../shared/files/owned-paths.mjs';
import { childRegistry } from '../../../shared/process/child-registry.mjs';
import { exec } from '../../../shared/process/child.mjs';
import { redactableValues } from '../../../shared/text/build-diagnostics.mjs';
import { propertyCredentialValues, redactValues } from '../../../shared/text/sanitize.mjs';
import { sessionLogStore } from '../../observation/infrastructure/logs/log-store.mjs';
import { angularCliPath } from '../../toolchain/infrastructure/angular-cli.mjs';
import { withLoginEnv } from '../../toolchain/infrastructure/login-env.mjs';
import { resolveCommand, sessionWorkspace } from '../../toolchain/infrastructure/project-command.mjs';
import { detectNativeCause } from '../domain/native-cause.mjs';
import { NATIVE_CAUSES, buildFailureCause, createRepairPolicy, nativeFailureCode } from '../domain/native-repair.mjs';
import { chooseJdk, gradleLauncher, gradleTask } from './gradle-project.mjs';
import { nativeEnv, pointAtSdk, withoutCi } from './native-env.mjs';
import { repairNativeCause } from './native-repair.mjs';
import { gradleDaemonPids } from './native/gradle-daemons.mjs';
import { patchAdvancedHttpHeaders } from './native/ios-compat.mjs';
import { adoptSdkDir, carryLocalFiles, carryNativeProject } from './native/local-files.mjs';
import { curlStallGuard } from './pod-download.mjs';
import { runStep, saveStepOutput } from './run-step.mjs';
import { DERIVED_DATA, appSigningSettings, developmentTeamFor, simulatorArch, xcodeContainer } from './xcode-project.mjs';

const exists = file => access(file).then(() => true, () => false);

/** Loaded when needed: the installer imports this module too. */
const defaultInstallBeautifier = async options => (await import('../../toolchain/infrastructure/install/install-xcbeautify.mjs')).installXcbeautify(options);

/**
 * Steps of a native build. The team's own commands (profile.steps) prepare the web bundle and
 * native project; without them the Runner uses the Capacitor default (build + `cap copy`, never
 * `cap sync`). The native compile is always the Runner's.
 */
export async function nativeSteps({ work, platform, profile = {}, physicalDevice = false, hostPlatform = process.platform }) {
  const steps = [];
  const declared = profile.steps?.length ? profile.steps : defaultNativeSteps(platform, JSON.parse(await readFile(path.join(work, 'package.json'), 'utf8')).scripts);
  steps.push(...declared.map(argv => ({ argv })));
  if (platform === 'android') {
    // Gradle's own cache keys tasks by content, so unchanged work is reused across session folders.
    // A warm daemon speeds the next build, but an idle one holds gigabytes of memory: it exits after 10 minutes.
    steps.push({ argv: [...gradleLauncher(hostPlatform), '-p', 'android', '--console=plain', '--build-cache', '--parallel', '-Dorg.gradle.daemon.idletimeout=600000'], gradle: true });
  } else {
    steps.push({ podInstall: true });
    steps.push({ argv: ['xcodebuild', '-scheme', profile.scheme ?? 'App', '-configuration', 'Debug', '-sdk', physicalDevice ? 'iphoneos' : 'iphonesimulator',
      '-destination', physicalDevice ? 'generic/platform=iOS' : 'generic/platform=iOS Simulator', '-derivedDataPath', DERIVED_DATA,
      // A generic Simulator destination otherwise compiles every architecture, doubling the build.
      // The Simulator signs ad hoc ("Sign to Run Locally", no team or profile), as Xcode does: unsigned, the app loses its entitlements and the Keychain fails with -34018.
      ...(physicalDevice ? ['-allowProvisioningUpdates', '-allowProvisioningDeviceRegistration'] : ['CODE_SIGN_IDENTITY=-', 'ONLY_ACTIVE_ARCH=YES']),
      'build'], xcode: true });
  }
  return steps;
}

/** Runs every step in the isolated workspace; the first non-zero exit fails the build with its step. */
const freeBytesOf = directory => freeBytesProbe(directory).catch(() => Infinity);

export const NATIVE_MIN_FREE_BYTES = 3 * 1024 ** 3;

export async function runNativeBuild({ freeBytes = freeBytesOf, sessionRoot, sessionId, work, platform, stage, flavorByStage = {}, profile, nodePath, npmCliPath, env = {}, signal, onStep, beforeCompile, physicalDevice = false, signingTeam = async () => null, idleMs = 45 * 60000, localSource, loginEnv = withLoginEnv, installBeautifier = defaultInstallBeautifier }) {
  const steps = await nativeSteps({ work, platform, profile, physicalDevice });
  const source = await loginEnv();
  const childEnv = nativeEnv({ nodePath, env, source });
  const ciGiven = source.CI !== undefined || env.CI !== undefined;
  if (platform === 'ios') Object.assign(childEnv, await curlStallGuard(path.join(sessionRoot, 'curl-home')));
  // O gradle.properties chega íntegro ao workspace; o que o app versionou como credencial não pode escapar por log, evento ou dump.
  const secretValues = [];
  const learnSecrets = async () => {
    const texts = await Promise.all(['gradle.properties', 'local.properties', 'keystore.properties', 'key.properties'].map(name => readFile(path.join(work, 'android', name), 'utf8').catch(() => '')));
    secretValues.splice(0, secretValues.length, ...new Set([...redactableValues(env), ...texts.flatMap(propertyCredentialValues)].sort((a, b) => b.length - a.length)));
  };
  await learnSecrets();
  const logStore = sessionLogStore({ sessionRoot, sessionId });
  // xcbeautify only formats what is shown. It is fetched while the earlier steps run; when it is not there by the time xcodebuild starts (no network, blocked), the log is shown as xcodebuild prints it.
  let beautifier = null;
  if (platform === 'ios') installBeautifier({ signal }).then(file => { beautifier = file ? { file, args: ['--disable-colored-output', '--disable-logging', '--preserve-unbeautified'] } : null; }, () => {});
  const cliPath = () => angularCliPath(work, sessionRoot);
  const repairs = [], policy = createRepairPolicy();
  /** The Gradle variant the compile built (`brandDebug`), so the artifact collected is that one's. */
  let variant;
  const log = (severity, code, message) => logStore.append({ channel: 'runner', severity, code, message, ts: new Date().toISOString() });
  if (platform === 'android') {
    const { home, needed, major, given } = await chooseJdk(work, childEnv);
    if (given) {
      if (major && major !== needed) await log('warn', 'JAVA_HOME_MISMATCH', `O JAVA_HOME aponta para o Java ${major}, mas este projeto precisa do Java ${needed}. Se o build falhar, aponte JAVA_HOME para um JDK ${needed} ou defina OVERRIDE_JAVA_VERSION.`);
    } else if (home) {
      childEnv.JAVA_HOME = home;
      if (major !== needed) await log('warn', 'JDK_FALLBACK', `Este projeto precisa do Java ${needed}, que não está instalado; usando o Java ${major}. Para instalar o correto: https://adoptium.net/temurin/releases/?version=${needed}`);
    }
  }
  try {
    if (localSource && await carryNativeProject({ from: localSource, to: work, platform }).catch(() => 0)) await log('info', 'NATIVE_PROJECT_LOCAL', `O projeto nativo ${platform === 'ios' ? 'do iPhone' : 'do Android'} da sua pasta foi usado como ponto de partida, como no ${platform === 'ios' ? 'Xcode' : 'Android Studio'}.`);
    for (const [index, step] of steps.entries()) {
      signal?.throwIfAborted();
      let argv = step.argv;
      if (step.podInstall) {
        const dir = path.dirname((await xcodeContainer(work)).path);
        if (!(await exists(path.join(work, dir, 'Podfile'))) || await exists(path.join(work, dir, 'Pods/Manifest.lock'))) continue;
        argv = ['pod', 'install'];
        step.cwd = dir;
      }
      if (step.gradle && !(await access(path.join(work, 'android/gradlew')).then(() => true, () => false))) throw new RunnerError('NATIVE_PROJECT_MISSING', { platform: 'android' });
      // A compile that runs out of disk dies late and looks like a project failure: refuse before it starts.
      if ((step.gradle || step.xcode) && await freeBytes(work) < NATIVE_MIN_FREE_BYTES) throw new RunnerError('NATIVE_DISK_INSUFFICIENT');
      if (step.gradle || step.xcode) {
        // The files the person keeps out of Git (SDK location, Firebase configuration, signing keys) are what makes the build work in their terminal.
        if (localSource) {
          const skipped = [];
          const carried = await carryLocalFiles({ from: localSource, to: work, platform, onSkip: (relative, bytes) => skipped.push(`${relative} (${Math.ceil(bytes / 1024 / 1024)} MB)`) }).catch(() => []);
          if (skipped.length) await log('warn', 'LOCAL_FILES_SKIPPED', `Arquivos locais grandes demais para levar para a sessão: ${skipped.join(', ')}. O build pode falhar sem eles; coloque-os no projeto ou use um caminho absoluto.`);
          if (carried.length) await log('info', 'LOCAL_FILES_CARRIED', `${carried.length} ${carried.length === 1 ? 'arquivo local' : 'arquivos locais'} da sua pasta levados para esta sessão.\n${carried.join(', ')}`);
        }
        await learnSecrets();
        if (step.gradle && env.ANDROID_HOME === undefined) {
          const chosen = await adoptSdkDir({ work, fallback: childEnv.ANDROID_HOME }).catch(() => null);
          if (chosen && chosen !== childEnv.ANDROID_HOME) pointAtSdk(childEnv, chosen);
        }
        await beforeCompile?.();
      }
      if (step.gradle) {
        const task = await gradleTask(work, stage, profile?.flavor, flavorByStage);
        variant = task.replace(/^assemble/, '').replace(/^./, first => first.toLowerCase());
        argv = [...argv, task];
      }
      if (step.xcode) {
        // Plugin sources are regenerated by the project's own steps, so patch right before compiling.
        const patched = await patchAdvancedHttpHeaders(work);
        if (patched.length) await log('trace', 'IOS_COMPAT_PATCH', `Ajuste de compatibilidade com o Xcode 26 aplicado só nesta sessão: ${patched.join(', ')}.`);
        const container = await xcodeContainer(work);
        argv = ['xcodebuild', container.flag, container.path, ...argv.slice(1)];
        if (physicalDevice) {
          const signing = await appSigningSettings(work, argv, { env: childEnv });
          // The project's own team is kept; else the profile that covers this app id; else the team of this Mac's own development certificate (what Xcode itself offers).
          const found = await developmentTeamFor(signing);
          const team = found ? { id: found } : signing.team ? null : await signingTeam().catch(() => null);
          if (team) {
            argv.push(`DEVELOPMENT_TEAM=${team.id}`);
            await log('info', 'NATIVE_SIGNING_TEAM', `Assinando o app do iPhone com ${team.name ? `a equipe ${team.name}` : 'a equipe de desenvolvimento deste Mac'}.`);
          } else if (!signing.team) await log('warn', 'NATIVE_SIGNING_TEAM_MISSING', 'Nenhuma equipe de desenvolvimento Apple foi encontrada neste Mac: o Xcode vai tentar assinar com a conta dele.');
        } else argv.push(`ARCHS=${await simulatorArch(path.join(work, path.dirname(container.path), 'Pods'))}`);
      }
      const label = commandText(argv);
      await onStep?.({ index, total: steps.length, label });
      await log('info', 'NATIVE_STEP', `Passo ${index + 1} de ${steps.length}: ${label}`);
      const cwd = path.join(work, step.cwd ?? '');
      const execute = async (command, directory = cwd) => {
        const { file, args } = await resolveCommand(command, { work, nodePath, npmCliPath, cliPath });
        const compiles = step.gradle || step.xcode;
        const rawPath = compiles ? await ownedPath(sessionRoot, `native-step-${index + 1}.raw.log`).catch(() => null) : null;
        const before = step.gradle ? await gradleDaemonPids() : undefined;
        try { return await runStep({ file, args, cwd: directory, env: compiles ? withoutCi(childEnv, ciGiven) : childEnv, logStore, secretValues, workspaceRoot: sessionWorkspace(sessionRoot), signal, idleMs, rawPath, beautifier: step.xcode ? beautifier : null }); }
        // The warm daemon this build started outlives it on purpose (the next build is faster); the Runner records it, so it ends with the Runner. One that was already running is not the Runner's and is never touched.
        finally { if (before) for (const pid of await gradleDaemonPids()) if (!before.has(pid)) await childRegistry.remember(pid); }
      };
      let result = await execute(argv);
      while (result.code !== 0) {
        // The tool ran out of disk halfway (xcodebuild, gradle, npm or pod): that is the cause, whatever else its output says.
        if (DISK_FULL_OUTPUT.test(result.output)) {
          await log('error', 'NATIVE_STEP_FAILED', `O passo ${index + 1} falhou por falta de espaço em disco (código ${result.code}): ${label}`);
          throw new RunnerError('NATIVE_DISK_INSUFFICIENT', { step: index + 1, exitCode: result.code });
        }
        const detected = detectNativeCause(result.output, step);
        if (!detected || !policy.shouldRepair(detected.cause)) {
          await log('error', 'NATIVE_STEP_FAILED', `O passo ${index + 1} falhou (código ${result.code}): ${label}`);
          // A step that dies silently on a full disk looks like a project failure: say so when the disk is the likelier cause.
          const free = await freeBytesOf(work);
          if (free < 1024 ** 3) await log('warn', 'DISK_FULL', `O disco está quase cheio (${Math.round(free / 1024 ** 2)} MB livres): o passo pode ter falhado por falta de espaço. Libere espaço em Ajustes e rode de novo.`);
          // O log de eventos só guarda linhas reconhecidas; sem o fim da saída crua a causa real se perde.
          const dump = await saveStepOutput(sessionRoot, index + 1, result.output, secretValues, sessionWorkspace(sessionRoot));
          if (dump) await log('info', 'NATIVE_STEP_OUTPUT', `O fim da saída do passo ${index + 1} foi salvo para consulta.\nArquivo: ${path.basename(dump)}, na pasta da sessão.`);
          // What the tool itself said went wrong goes with the failure, so the person reads the cause and not only that the build failed.
          const cause = buildFailureCause(result.output, step);
          throw new RunnerError(nativeFailureCode(detected?.cause), { step: index + 1, exitCode: result.code, repairs, ...(cause ? { cause: redactValues(cause, secretValues).split(sessionWorkspace(sessionRoot) + path.sep).join('') } : {}) });
        }
        const { repairCode } = NATIVE_CAUSES[detected.cause];
        const applied = await repairNativeCause(detected, { work, platform, argv, execute, childEnv, signal });
        repairs.push({ code: repairCode, step: index + 1, action: applied?.action ?? null });
        await log(applied ? 'warn' : 'error', repairCode, applied ? `O passo ${index + 1} parou por uma falha conhecida e o Runner já corrigiu: ${applied.action}. Os erros acima foram tratados; repetindo o passo.` : 'Reparo automático indisponível nesta máquina.');
        if (!applied) throw new RunnerError(nativeFailureCode(detected.cause), { step: index + 1, exitCode: result.code, repairs });
        signal?.throwIfAborted();
        result = await execute(applied.argv ?? argv);
      }
    }
  } finally { await logStore.close(); }
  return { steps: steps.length, repairs, ...(variant ? { variant } : {}) };
}
