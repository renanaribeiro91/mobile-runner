// @ts-check
/** The states of a device this computer does not reach now. */
export const UNREACHABLE_STATES = Object.freeze(['OFFLINE', 'UNAVAILABLE', 'DISCONNECTED']);
export const NOT_READY = Object.freeze({
  BOOTABLE: 'Ligue o aparelho para ver a tela.',
  IMAGE_MISSING: 'O aparelho virtual ainda não está instalado.',
  DISCONNECTED: 'O aparelho não está conectado.',
  UNAVAILABLE: 'O Runner não alcança o aparelho. Confira o cabo ou o Wi-Fi.',
  UNAUTHORIZED: 'Desbloqueie o celular, marque Sempre permitir e toque em Permitir quando ele perguntar sobre este computador.',
  OFFLINE: 'O aparelho não responde. Desbloqueie a tela e reconecte o cabo ou o Wi-Fi.',
  CONNECTING: 'O aparelho está conectando. Aguarde alguns segundos e confirme a autorização no aparelho, se ela aparecer.',
  NO_PERMISSIONS: 'O Linux não liberou o USB para este usuário. Adicione a regra udev do fabricante (grupo plugdev) e reconecte o cabo.',
});
