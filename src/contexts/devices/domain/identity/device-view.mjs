// @ts-check

const NOT_READY = Object.freeze({
  BOOTABLE: 'Ligue o aparelho para ver a tela.',
  IMAGE_MISSING: 'O aparelho virtual ainda não está instalado.',
  DISCONNECTED: 'O aparelho não está conectado.',
  UNAVAILABLE: 'O Runner não alcança o aparelho. Confira o cabo ou o Wi-Fi.',
  UNAUTHORIZED: 'Desbloqueie o celular, marque Sempre permitir e toque em Permitir quando ele perguntar sobre este computador.',
  OFFLINE: 'O aparelho está sem conexão.',
  CONNECTING: 'O aparelho está conectando. Aguarde alguns segundos e confirme a autorização no aparelho, se ela aparecer.',
  NO_PERMISSIONS: 'O Linux não liberou o USB para este usuário. Adicione a regra udev do fabricante (grupo plugdev) e reconecte o cabo.',
});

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
