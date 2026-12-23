import path from 'node:path';
import { errorMessages } from '../../../../shared/domain/error-messages.mjs';
import { nativeChoice } from '../../../../shared/domain/pipeline.mjs';
import { resolveBinary } from '../../../../shared/process/resolve-binary.mjs';
import { androidProfile } from '../../../devices/infrastructure/android/android-app.mjs';
import { chooseTarget, findTarget } from '../../../devices/infrastructure/device-targets.mjs';
import { PROJECT_CONTRACT_FILE } from '../../../projects/application/project-contract.mjs';
import { readRevisionFile } from '../../../projects/application/revision-files.mjs';
import { requiredFields } from '../../../projects/infrastructure/config-contracts.mjs';
import { toolSearchDirs } from '../../../toolchain/infrastructure/toolchains.mjs';
import { XCODE_PROBLEMS } from '../../../toolchain/infrastructure/xcode.mjs';
import { issue, pending } from './plan-report.mjs';

const UNREACHABLE_STATES = ['OFFLINE', 'UNAVAILABLE', 'DISCONNECTED'];
const NOT_READY_ISSUES = { UNAUTHORIZED: 'DEVICE_NOT_READY', CONNECTING: 'DEVICE_NOT_READY', NO_PERMISSIONS: 'DEVICE_NO_PERMISSIONS' };
const usableTargets = targets => targets.filter(target => !['IMAGE_MISSING', ...Object.keys(NOT_READY_ISSUES), ...UNREACHABLE_STATES].includes(target.state));
const notReady = code => issue(code, errorMessages[code]);
const missingTools = { java: { name: 'Java', installId: 'jdk' }, xcodebuild: { name: 'Xcode' }, pod: { name: 'CocoaPods', installId: 'cocoapods' } };
const androidProfileProblems = {
  ANDROID_PROFILE_NOT_FOUND: 'O perfil escolhido não existe neste aparelho. Escolha outro perfil (de trabalho ou pessoal).',
  ANDROID_PROFILE_PAUSED: 'O perfil de trabalho está pausado. Ative-o no aparelho e verifique de novo.',
};
/** Only an app served by the Runner (Desenvolver or Testar uma branch) on a physical iPhone loads from this Mac over the network; every Android uses `adb reverse`. An installed app is complete on the device. */
export const reachesMacOverLan = (selection, target) => selection.platform === 'ios' && !selection.install && Boolean(target.physical);

export async function checkPlatform(plan) {
  if (!plan.repository) return pending('Escolha um projeto para conferir a plataforma.');
  // Without the chosen code there is no .mobile-runner.json: checking the registration instead would report false problems.
  if (!plan.evidence.commitSha) return pending(plan.branchPending('a plataforma'));
  if (!plan.contract) return pending('A plataforma é conferida depois da configuração.');
  requiredFields(plan.contract, { ...plan.selection, manifest: plan.repository.manifest });
  if (plan.selection.platform === 'ios' && plan.platform !== 'darwin') {
    return issue('PLATFORM_UNSUPPORTED', 'iOS requer macOS.');
  }
  const choice = nativeChoice(plan.selection.platform, plan.selection.stage, { flavors: (plan.nativeFacts?.android?.flavors ?? []).map(flavor => flavor.name),
    schemes: plan.nativeFacts?.ios?.schemes ?? [], chosen: plan.selection.platform === 'android' ? plan.runProfile?.flavor : plan.runProfile?.scheme,
    mapped: plan.repository.manifest.platforms?.android?.flavorByStage?.[plan.selection.stage] });
  if (choice?.needed) return issue(choice.kind === 'flavor' ? 'ANDROID_FLAVOR_REQUIRED' : 'IOS_SCHEME_REQUIRED',
    `Escolha a variante do ambiente "${plan.selection.stage}": ${choice.options.join(', ')}.`);
  if (plan.selection.platform !== 'web') {
    // The shortcuts macOS keeps at /usr/bin/java and /usr/bin/xcodebuild exist without the tool: it is asked, as the doctor does.
    const missingTool = tool => ({ ...issue('TOOLCHAIN_MISSING', `${missingTools[tool].name} não encontrado.`), ...(missingTools[tool].installId ? { action: { kind: 'install-tool', installId: missingTools[tool].installId, label: `Instalar ${missingTools[tool].name}` } } : {}) });
    // A Java that is slow to answer is a warning on the final result: every other check (project, devices, images, LAN) still runs.
    let slowJava = false;
    const withSlowJava = result => slowJava && result.status !== 'blocked' ? { ...result, status: 'warn', code: result.code ?? 'JAVA_SLOW', message: `${result.message} ${errorMessages.JAVA_SLOW}` } : result;
    if (plan.selection.platform === 'android') { const java = await plan.toolProbes.java(); if (java && 'slow' in java && java.slow) slowJava = true; else if (!java) return missingTool('java'); }
    else {
      const xcode = await plan.toolProbes.xcode();
      if (!xcode.ok) return issue(XCODE_PROBLEMS[xcode.reason], errorMessages[XCODE_PROBLEMS[xcode.reason]]);
      try { await resolveBinary('pod', { extraDirs: toolSearchDirs() }); } catch { return missingTool('pod'); }
    }
    // android/ is often gitignored: only the project's own scripts (cap add android, a generator script) can create it.
    if (plan.selection.platform === 'android' && !plan.projectRun?.declared) {
      const gradlew = await readRevisionFile(plan.sourceRoot, plan.gitSource.sha, path.posix.join(plan.repository.manifest.packageRoot ?? '.', 'android/gradlew'), true).catch(() => null);
      if (gradlew === null) return issue('NATIVE_PROJECT_MISSING', `Esta versão do código não tem o projeto Android e o ${PROJECT_CONTRACT_FILE} não configura um script que o gere. Configure o Android no ${PROJECT_CONTRACT_FILE}.`);
    }
    let targets;
    try { targets = await plan.deviceList(plan.selection.platform); }
    catch { return plan.selection.platform === 'android'
      ? { ...issue('TOOLCHAIN_MISSING', 'O Android SDK não foi encontrado.'), action: { kind: 'install-tool', installId: 'android-sdk', label: 'Instalar Android SDK' } }
      : { ...issue('TOOLCHAIN_MISSING', 'Os simuladores do iPhone não estão disponíveis.'), action: { kind: 'install-tool', installId: 'ios-simulator-runtime', label: 'Instalar simulador do iPhone' } }; }
    const picked = findTarget(targets, plan.selection.device);
    if (plan.selection.device && !picked) return issue('DEVICE_UNREACHABLE', 'O aparelho escolhido não está mais disponível. Escolha outro.');
    if (!targets.length && plan.served) return issue('DEVICE_UNREACHABLE', `Nenhum aparelho disponível. ${plan.selection.platform === 'ios' ? 'Abra um Simulador ou conecte um iPhone' : 'Ligue um emulador ou conecte o aparelho'}: o app busca as telas no Runner e precisa saber de qual aparelho.`);
    if (!targets.length) return withSlowJava({ status: 'warn', message: 'Nenhum emulador ou simulador disponível: o app será gerado, sem abrir.' });
    if (picked && NOT_READY_ISSUES[picked.state]) return notReady(NOT_READY_ISSUES[picked.state]);
    if (UNREACHABLE_STATES.includes(picked?.state)) return issue('DEVICE_UNREACHABLE', errorMessages.DEVICE_UNREACHABLE);
    const usable = usableTargets(targets);
    const blocked = targets.find(target => NOT_READY_ISSUES[target.state]);
    if (usable.length === 0) return blocked ? notReady(NOT_READY_ISSUES[blocked.state])
      : targets.some(target => UNREACHABLE_STATES.includes(target.state)) ? issue('DEVICE_UNREACHABLE', errorMessages.DEVICE_UNREACHABLE) : issue('AVD_IMAGE_MISSING', errorMessages.AVD_IMAGE_MISSING);
    if (picked?.state === 'IMAGE_MISSING') return issue('AVD_IMAGE_MISSING', errorMessages.AVD_IMAGE_MISSING);
    // The rule Start applies (devices.chooseTarget): with no choice, never a phone.
    const chosen = chooseTarget(targets, plan.selection.device);
    if (!chosen) return issue('DEVICE_UNREACHABLE', 'Só há aparelho físico conectado, e ele só é usado quando você o escolhe. Escolha-o na lista ou ligue um emulador ou simulador.');
    plan.chosenDevice = chosen;
    // Only a running device can say which profile receives the app; a bootable one is checked at Start.
    let profile = '';
    if (plan.selection.platform === 'android' && chosen.state === 'ATTACHED') {
      try { const found = await androidProfile(chosen.id, plan.selection.androidUser); profile = found ? ` — ${found.label}` : ''; }
      catch (error) { return issue(error.code ?? 'DEVICE_UNREACHABLE', androidProfileProblems[error.code] ?? 'Não foi possível ler os perfis do aparelho.'); }
    }
    const where = `Instala e abre em ${chosen.name}${profile}${chosen.state === 'BOOTABLE' ? ' (será ligado)' : ''}.`;
    // The iPhone's app goes through the tunnel of the Runner's agent (cable or Wi-Fi, no connection into this computer): a LAN that a VPN captures is only said, not a warning.
    const lan = reachesMacOverLan({ ...plan.selection, install: plan.install }, chosen) ? await plan.deviceHost() : null;
    if (lan?.kind === 'none' && !lan.inconclusive) return withSlowJava({ status: 'ok', message: `${where} ${lan.iface ? 'A VPN deste computador coloca a rede local no túnel dela' : 'Este computador não está numa rede local'}: o app vai pelo túnel do agente do iPhone.` });
    return withSlowJava({ status: 'ok', message: where });
  }
  return { status: 'ok', quiet: true, message: 'Roda no navegador.' };
}
