// @ts-check
import { devicePaths } from './device-paths.mjs';

/** What a person does about an Android that announces itself on the Wi-Fi and this computer cannot talk to. @param {boolean} mac */
export const phoneOutOfReach = mac => mac
  ? `Em ${devicePaths.macLocalNetwork}, deixe o Mobile Runner ligado. Se já estiver, feche e abra o Runner: o macOS pode manter o bloqueio até isso.`
  : 'Confira se o firewall deste computador deixa o Mobile Runner usar a rede local e se o Wi-Fi não separa os aparelhos, como redes de visitantes fazem.';
