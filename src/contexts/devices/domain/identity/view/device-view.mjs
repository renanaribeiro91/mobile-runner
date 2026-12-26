// @ts-check
import { NOT_READY } from './device-view.constants.mjs';

/** Why a device in this state cannot be used, in words for the person; nothing when it can. @param {string} state @returns {string | undefined} */
export const notReadyReason = state => state === 'ATTACHED' ? undefined : /** @type {Record<string, string>} */ (NOT_READY)[state] ?? 'O aparelho não está pronto.';

/**
 * Whether a device shows its screen with no session, as its adapter declares it: Android (emulator or phone) streams from adb and the Simulator from simctl; a physical iPhone has no
 * capture command outside the session's control, so it says why instead of offering a button that does nothing.
 * @param {{ platform: string, state: string, physical?: boolean }} device
 * @returns {{ available: true } | { available: false, reason: string }}
 */
export function viewOf({ platform, state, physical = false }) {
  const missing = notReadyReason(state);
  if (missing) return { available: false, reason: missing };
  if (platform === 'ios' && physical) return { available: false, reason: 'Para ver a tela do iPhone, abra Espelhamento e escolha o iPhone, ou inicie uma sessão nele.' };
  return { available: true };
}
