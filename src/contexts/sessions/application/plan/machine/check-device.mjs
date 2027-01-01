import { errorMessages } from '../../../../../shared/domain/errors/error-messages.mjs';
import { UNREACHABLE_STATES } from '../../../../devices/domain/identity/view/device-view.constants.mjs';
import { androidProfile } from '../../../../devices/infrastructure/android/app/android-app.mjs';
import { chooseTarget, findTarget } from '../../../../devices/infrastructure/inventory/list/device-targets.mjs';
import { issue } from '../report/plan-report.mjs';
import { NOT_READY_ISSUES } from './check-device.constants.mjs';
import { missingTool } from './check-tools.mjs';

const usableTargets = targets => targets.filter(target => !['IMAGE_MISSING', ...Object.keys(NOT_READY_ISSUES), ...UNREACHABLE_STATES].includes(target.state));
const notReady = code => issue(code, errorMessages[code]);
const NO_DEVICE_LIST = {
  android: () => missingTool('O Android SDK não foi encontrado.', 'android-sdk', 'Instalar Android SDK'),
  ios: () => missingTool('Os simuladores do iPhone não estão disponíveis.', 'ios-simulator-runtime', 'Instalar simulador do iPhone'),
};
const androidProfileProblems = {
  ANDROID_PROFILE_NOT_FOUND: errorMessages.ANDROID_PROFILE_NOT_FOUND,
  ANDROID_PROFILE_PAUSED: 'O perfil de trabalho está pausado. Ative-o no aparelho e verifique de novo.',
};
/** Only an app served by the Runner (Desenvolver or Testar uma branch) on a physical iPhone loads from this Mac over the network; every Android uses `adb reverse`. An installed app is complete on the device. */
export const reachesMacOverLan = (selection, target) => selection.platform === 'ios' && !selection.install && Boolean(target.physical);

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
  return ` ${lan.iface ? 'A VPN deste computador coloca a rede local no túnel dela' : 'Este computador não está numa rede local'}: o app vai pelo túnel do automatizador, que só abre com Agente pode tocar e digitar ligado.`;
}

export async function checkDevice(plan) {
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
