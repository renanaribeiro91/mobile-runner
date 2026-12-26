import path from 'node:path';
import { errorMessages } from '../../../../../shared/domain/errors/error-messages.mjs';
import { nativeChoice } from '../../../../../shared/domain/sessions/pipeline/pipeline.mjs';
import { resolveBinary } from '../../../../../shared/process/execution/binary/resolve-binary.mjs';
import { commitNeeds, folderNeeds } from '../../../../build/application/native-needs.mjs';
import { xcodeServes } from '../../../../build/domain/capacitor-needs.mjs';
import { appleAccountVerdict } from '../../../../devices/domain/identity/apple/apple-account.mjs';
import { androidProfile } from '../../../../devices/infrastructure/android/app/android-app.mjs';
import { chooseTarget, findTarget } from '../../../../devices/infrastructure/inventory/list/device-targets.mjs';
import { PROJECT_CONTRACT_FILE } from '../../../../projects/application/contract/reading/project-contract.constants.mjs';
import { readRevisionFile } from '../../../../projects/application/contract/reading/revision-files.mjs';
import { requiredFields } from '../../../../projects/infrastructure/contracts/config-contracts.mjs';
import { installableMajor } from '../../../../toolchain/infrastructure/java/jdk.mjs';
import { toolSearchDirs } from '../../../../toolchain/infrastructure/environment/tools/tool-search.mjs';
import { XCODE_PROBLEMS } from '../../../../toolchain/infrastructure/apple/xcode.constants.mjs';
import { issue, pending } from '../report/plan-report.mjs';
import { UNREACHABLE_STATES, NOT_READY_ISSUES } from './check-platform.constants.mjs';

const usableTargets = targets => targets.filter(target => !['IMAGE_MISSING', ...Object.keys(NOT_READY_ISSUES), ...UNREACHABLE_STATES].includes(target.state));
const notReady = code => issue(code, errorMessages[code]);
const missingTool = (message, installId, label, version) => ({ ...issue('TOOLCHAIN_MISSING', message), action: { kind: 'install-tool', installId, label, ...(version ? { version: String(version) } : {}) } });
const NO_DEVICE_LIST = {
  android: () => missingTool('O Android SDK não foi encontrado.', 'android-sdk', 'Instalar Android SDK'),
  ios: () => missingTool('Os simuladores do iPhone não estão disponíveis.', 'ios-simulator-runtime', 'Instalar simulador do iPhone'),
};
const androidProfileProblems = {
  ANDROID_PROFILE_NOT_FOUND: 'O perfil escolhido não existe neste aparelho. Escolha outro perfil (de trabalho ou pessoal).',
  ANDROID_PROFILE_PAUSED: 'O perfil de trabalho está pausado. Ative-o no aparelho e verifique de novo.',
};
/** Only an app served by the Runner (Desenvolver or Testar uma branch) on a physical iPhone loads from this Mac over the network; every Android uses `adb reverse`. An installed app is complete on the device. */
export const reachesMacOverLan = (selection, target) => selection.platform === 'ios' && !selection.install && Boolean(target.physical);

/** The flavor or scheme to build, when the project has more than one and the environment does not say which. */
function choiceProblem({ selection: { platform, stage }, nativeFacts, runProfile, repository }) {
  const choice = nativeChoice(platform, stage, { flavors: (nativeFacts?.android?.flavors ?? []).map(flavor => flavor.name),
    schemes: nativeFacts?.ios?.schemes ?? [], chosen: platform === 'android' ? runProfile?.flavor : runProfile?.scheme,
    mapped: repository.manifest.platforms?.android?.flavorByStage?.[stage] });
  return choice?.needed ? issue(choice.kind === 'flavor' ? 'ANDROID_FLAVOR_REQUIRED' : 'IOS_SCHEME_REQUIRED', `Escolha a variante do ambiente "${stage}": ${choice.options.join(', ')}.`) : null;
}

/** What this project needs of the computer, from the version chosen: the folder for its working copy, the commit for a branch. */
const needsOf = ({ repository, selection, gitSource, sourceRoot }) => (gitSource.mode === 'local' ? folderNeeds(repository, selection.platform) : commitNeeds(repository, selection.platform, { root: sourceRoot, sha: gitSource.sha }))
  .catch(() => ({}));

/** The shortcuts macOS keeps at /usr/bin/java and /usr/bin/xcodebuild exist without the tool: it is asked, as Prerequisites does. `notes` do not stop the session. */
const checkTools = {
  async android(plan) {
    const [java, { java: need }] = await Promise.all([plan.toolProbes.java(), needsOf(plan)]);
    const version = need ? installableMajor(need) : null;
    if (!java) return { problem: missingTool('Java não encontrado.', 'jdk', 'Instalar Java', version) };
    if (java.slow) return { notes: [{ code: 'JAVA_SLOW', message: errorMessages.JAVA_SLOW }] };
    const absent = version && plan.toolProbes.jdk && !await plan.toolProbes.jdk(need);
    return absent ? { notes: [{ code: 'JAVA_PROJECT_VERSION', message: `O Java ${version}, que este projeto pede, será instalado ao iniciar; os outros projetos continuam com o deles.` }] } : {};
  },
  async ios(plan) {
    const [xcode, needs] = await Promise.all([plan.toolProbes.xcode(), needsOf(plan)]);
    if (!xcode.ok) return { problem: issue(XCODE_PROBLEMS[xcode.reason], errorMessages[XCODE_PROBLEMS[xcode.reason]]) };
    const pod = await resolveBinary('pod', { extraDirs: toolSearchDirs() }).catch(() => null);
    if (!pod) return { problem: missingTool('CocoaPods não encontrado.', 'cocoapods', 'Instalar CocoaPods') };
    return { teams: needs.teams, notes: xcodeServes(xcode.version, needs.xcode) ? []
      : [{ code: 'XCODE_PROJECT_VERSION', message: `Este projeto pede o Xcode ${needs.xcode.xcode} ou mais novo e este Mac tem o ${xcode.version}: o build pode falhar. Atualize o Xcode pela App Store.` }] };
  },
};

/** Only an app built for a real iPhone is signed: the account matters there and nowhere else. */
async function accountNotes({ chosenDevice, toolProbes, repository }, teams) {
  if (!chosenDevice?.physical || !teams || !toolProbes.teams) return [];
  const { ok, message } = appleAccountVerdict({ teams: await toolProbes.teams(), projects: [{ name: repository.manifest.displayName ?? 'Este projeto', teams }] });
  return ok ? [] : [{ code: 'APPLE_ACCOUNT_MISSING', message }];
}

/** android/ is often gitignored: only the project's own scripts (cap add android, a generator script) can create it. */
async function nativeProjectProblem({ selection, projectRun, sourceRoot, gitSource, repository }) {
  if (selection.platform !== 'android' || projectRun?.declared) return null;
  const gradlew = await readRevisionFile(sourceRoot, gitSource.sha, path.posix.join(repository.manifest.packageRoot ?? '.', 'android/gradlew'), true).catch(() => null);
  return gradlew === null ? issue('NATIVE_PROJECT_MISSING', `Esta versão do código não tem o projeto Android e o ${PROJECT_CONTRACT_FILE} não configura um script que o gere. Configure o Android no ${PROJECT_CONTRACT_FILE}.`) : null;
}

/** Why none of these devices can receive the app now; null when one can. */
function devicesProblem(targets, picked) {
  if (picked && NOT_READY_ISSUES[picked.state]) return notReady(NOT_READY_ISSUES[picked.state]);
  if (UNREACHABLE_STATES.includes(picked?.state)) return notReady('DEVICE_UNREACHABLE');
  if (!usableTargets(targets).length) {
    const blocked = targets.find(target => NOT_READY_ISSUES[target.state]);
    if (blocked) return notReady(NOT_READY_ISSUES[blocked.state]);
    return notReady(targets.some(target => UNREACHABLE_STATES.includes(target.state)) ? 'DEVICE_UNREACHABLE' : 'AVD_IMAGE_MISSING');
  }
  return picked?.state === 'IMAGE_MISSING' ? notReady('AVD_IMAGE_MISSING') : null;
}

/** Only a running device can say which profile receives the app; a bootable one is checked at Start. */
async function describeProfile({ platform, androidUser }, device) {
  if (platform !== 'android' || device.state !== 'ATTACHED') return { text: '' };
  try { const found = await androidProfile(device.id, androidUser); return { text: found ? ` — ${found.label}` : '' }; }
  catch (error) { return { problem: issue(error.code ?? 'DEVICE_UNREACHABLE', androidProfileProblems[error.code] ?? 'Não foi possível ler os perfis do aparelho.') }; }
}

/** A LAN that does not reach this computer leaves the automator's tunnel (cable or Wi-Fi, no connection into this computer): it is said, not a warning. */
async function tunnelNote(plan, device) {
  const lan = reachesMacOverLan({ ...plan.selection, install: plan.install }, device) ? await plan.deviceHost() : null;
  if (lan?.kind !== 'none' || lan.inconclusive) return '';
  return ` ${lan.iface ? 'A VPN deste computador coloca a rede local no túnel dela' : 'Este computador não está numa rede local'}: o app vai pelo túnel do automatizador, que o Runner abre no iPhone.`;
}

async function checkDevice(plan) {
  const { platform, device } = plan.selection;
  const targets = await (async () => plan.deviceList(platform))().catch(() => null);
  if (!targets) return NO_DEVICE_LIST[platform]();
  const picked = findTarget(targets, device);
  if (device && !picked) return issue('DEVICE_UNREACHABLE', 'O aparelho escolhido não está mais disponível. Escolha outro.');
  if (!targets.length) return plan.served
    ? issue('DEVICE_UNREACHABLE', `Nenhum aparelho disponível. ${platform === 'ios' ? 'Abra um Simulador ou conecte um iPhone' : 'Ligue um emulador ou conecte o aparelho'}: o app busca as telas no Runner e precisa saber de qual aparelho.`)
    : { status: 'warn', message: 'Nenhum emulador ou simulador disponível: o app será gerado, sem abrir.' };
  const problem = devicesProblem(targets, picked);
  if (problem) return problem;
  // The rule Start applies (devices.chooseTarget): with no choice, never a phone.
  const chosen = chooseTarget(targets, device);
  if (!chosen) return issue('DEVICE_UNREACHABLE', 'Só há aparelho físico conectado, e ele só é usado quando você o escolhe. Escolha-o na lista ou ligue um emulador ou simulador.');
  plan.chosenDevice = chosen;
  const profile = await describeProfile(plan.selection, chosen);
  return profile.problem ?? { status: 'ok', message: `Instala e abre em ${chosen.name}${profile.text}${chosen.state === 'BOOTABLE' ? ' (será ligado)' : ''}.${await tunnelNote(plan, chosen)}` };
}

/** What does not stop the session goes with the final result as a warning: every other check (project, devices, images, LAN) still runs. */
const withNotes = (result, notes) => result.status === 'blocked' || !notes.length ? result : { ...result, status: 'warn', code: result.code ?? notes[0].code, message: [result.message, ...notes.map(note => note.message)].join(' ') };

export async function checkPlatform(plan) {
  if (!plan.repository) return pending('Escolha um projeto para conferir a plataforma.');
  // Without the chosen code there is no .mobile-runner.json: checking the registration instead would report false problems.
  if (!plan.evidence.commitSha) return pending(plan.branchPending('a plataforma'));
  if (!plan.contract) return pending('A plataforma é conferida depois da configuração.');
  requiredFields(plan.contract, { ...plan.selection, manifest: plan.repository.manifest });
  const { platform } = plan.selection;
  if (platform === 'ios' && plan.platform !== 'darwin') return issue('PLATFORM_UNSUPPORTED', 'iOS requer macOS.');
  const choice = choiceProblem(plan);
  if (choice) return choice;
  if (platform === 'web') return { status: 'ok', quiet: true, message: 'Roda no navegador.' };
  const tools = await checkTools[platform](plan);
  const problem = tools.problem ?? await nativeProjectProblem(plan);
  if (problem) return problem;
  const result = await checkDevice(plan);
  return withNotes(result, [...(tools.notes ?? []), ...await accountNotes(plan, tools.teams)]);
}
