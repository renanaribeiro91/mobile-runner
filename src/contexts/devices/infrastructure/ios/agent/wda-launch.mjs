// @ts-check
import { setTimeout as delay } from 'node:timers/promises';
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { killTree } from '../../../../../shared/process/termination/kill-tree.mjs';
import { deviceAvailability, iosDeviceFailure, iosServiceInterrupted } from '../../connection/device-failures.mjs';
import { announcedAddress, deviceFailure, reasonOf } from './wda-output.mjs';

const LAUNCH_CEILING_MS = 10 * 60 * 1000;
const POLL_MS = 500;
/** How long an agent that announced its address may stay unreachable before the Mac's network is named as the cause. */
const UNREACHABLE_MS = 20000;

const MISSING_MS = 5000;

/** Why a phone whose agent is open does not answer this Mac: a VPN that takes the local network away, or two different networks. @param {string} address @param {(address: string) => Promise<boolean | null>} viaVpn */
const unreachableReason = async (address, viaVpn) => await viaVpn(address) === true
  ? `o controle abriu no aparelho (${address}), mas a VPN deste Mac está levando esse endereço para fora da rede local. Ligue o cabo USB, ou peça a quem cuida da VPN para liberar a rede local`
  : `o controle abriu no aparelho (${address}), mas este Mac não consegue falar com ele pela rede. Confira se o Mac e o aparelho estão na mesma rede Wi-Fi, ou ligue o cabo USB`;

/** Why the agent closed while opening. @param {string[]} tail @param {import('./wda-agent.d.mts').DeviceTarget | undefined} device @param {() => void} onUiAutomationOff */
function closedFailure(tail, device, onUiAutomationOff) {
  const text = tail.join('\n');
  if (device && /UI Automation/i.test(text)) onUiAutomationOff();
  if (iosServiceInterrupted(text)) return new RunnerError('WDA_SERVICE_INTERRUPTED', { reason: reasonOf(tail) });
  if (device) return deviceFailure(tail, 'WDA_UNAVAILABLE');
  return deviceAvailability({ message: text }) ?? new RunnerError('WDA_UNAVAILABLE', { reason: reasonOf(tail) || 'o agente do iOS fechou ao abrir' });
}

/** A cause the phone itself already told. @param {string[]} tail @param {import('./wda-agent.d.mts').DeviceTarget | undefined} device */
function knownFailure(tail, device) {
  const known = device ? iosDeviceFailure({ message: tail.join('\n') }, 'NONE') : undefined;
  return known?.code === 'NONE' ? undefined : known;
}

/** Past the ceiling the tool was still writing: it never got ready, which is not the same as falling silent (`silentMs`). @param {string[]} tail @param {import('./wda-agent.d.mts').DeviceTarget | undefined} device @param {number | undefined} silentMs */
function notReadyReason(tail, device, silentMs) {
  if (silentMs !== undefined) return `o agente do iOS parou de responder enquanto abria (${Math.round(silentMs / 1000)} s sem resposta)`;
  const last = reasonOf(tail);
  return `o agente do iOS não ficou pronto em ${Math.round(LAUNCH_CEILING_MS / 60000)} min${device ? ' (pelo cabo USB ele abre bem mais rápido que pelo Wi-Fi)' : ''}${last ? `; última mensagem do Xcode: ${last}` : ''}`;
}

/**
 * Waits until the agent that is opening answers ready. It ends early, naming the cause, when the agent closes, the phone cannot be reached or the session stops.
 * @param {{ run: import('./wda-agent.d.mts').LoggedRun, client: any, device: import('./wda-agent.d.mts').DeviceTarget | undefined, launchTimeoutMs: number, now: () => number, stopped: () => boolean, exited: () => boolean,
 *   failure?: () => any, onAddress: (address: string) => void, onUiAutomationOff: () => void, viaVpn: (address: string) => Promise<boolean | null> }} agent
 */
export async function waitAgentReady({ run, client, device, launchTimeoutMs, now, stopped, exited, failure, onAddress, onUiAutomationOff, viaVpn }) {
  let announced = '';
  let listeningSince = 0;
  // Over Wi-Fi xcodebuild takes minutes to open the agent while it keeps reporting: only silence for `launchTimeoutMs` (or the ceiling) ends the wait.
  const ceiling = now() + LAUNCH_CEILING_MS;
  let heard = run.output(), quietSince = now();
  let missingSince = 0;
  for (;;) {
    if (stopped()) { await killTree(/** @type {number} */ (run.child.pid)).catch(() => {}); throw new RunnerError('WDA_UNAVAILABLE', { reason: 'a sessão terminou antes do agente do iOS abrir' }); }
    if (exited()) throw closedFailure(run.tail(), device, onUiAutomationOff);
    const status = await client.status().catch(() => undefined);
    if (status?.ready === true) break;
    const address = announcedAddress(run.tail());
    if (address && !listeningSince) { onAddress(address); announced = address; listeningSince = now(); }
    // Open on the phone but not reachable from this Mac: say so in seconds, not after the ceiling.
    if (device && listeningSince && now() - listeningSince >= UNREACHABLE_MS) {
      await killTree(/** @type {number} */ (run.child.pid)).catch(() => {});
      throw new RunnerError('WDA_UNAVAILABLE', { reason: await unreachableReason(announced, viaVpn), pending: true });
    }
    // Neither this Mac nor any path sees the phone (iphone-path.mjs), for a few seconds: a network change makes it vanish for a moment.
    const unreachable = failure?.()?.message;
    missingSince = unreachable === 'DEVICE_NOT_CONNECTED' ? missingSince || now() : 0;
    if (missingSince && now() - missingSince >= MISSING_MS) {
      await killTree(/** @type {number} */ (run.child.pid)).catch(() => {});
      throw new RunnerError('IOS_DEVICE_USB_REQUIRED', { reason: 'este iPhone não aparece no cabo nem no Wi-Fi do Mac; deixe-o desbloqueado, e o Runner continua tentando', pending: true });
    }
    if (run.output() !== heard) { heard = run.output(); quietSince = now(); }
    if (now() - quietSince >= launchTimeoutMs || now() >= ceiling) {
      await killTree(/** @type {number} */ (run.child.pid)).catch(() => {});
      const silentMs = now() >= ceiling ? undefined : now() - quietSince;
      // The agent prints its address once it listens: then it did open on the device and only this Mac cannot reach it.
      throw knownFailure(run.tail(), device) ?? new RunnerError('WDA_UNAVAILABLE', { reason: listeningSince ? await unreachableReason(announced, viaVpn) : notReadyReason(run.tail(), device, silentMs), pending: true });
    }
    await delay(POLL_MS);
  }
}
