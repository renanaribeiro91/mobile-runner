// @ts-check
import { phoneOutOfReach } from '../../../../shared/domain/devices/phone-out-of-reach.mjs';
/** The devices: listed, created, opened and mirrored. @type {import('../catalog/tool.d.mts').ToolDefinition[]} */
/** The person's next step for an Android that is not in the list. */
const ALLOW_ONCE = 'Uma vez, com cabo: ligar Depuração USB, conectar o celular desbloqueado, marcar a caixinha Sempre permitir e tocar em Permitir. Depois disso, no Android 11 ou mais novo, com Depuração por Wi-Fi ligada, ele aparece sozinho sem cabo. Os passos estão em Espelhamento › Preparar um Android.';
const NEARBY = `Um Android com a Depuração por Wi-Fi ligada está na rede e ainda não liberou este computador. ${ALLOW_ONCE}`;
export const ANDROID_MISSING = { code: NEARBY, allow: NEARBY, blocked: `Um Android está na rede, mas este computador não consegue falar com ele. ${phoneOutOfReach(process.platform === 'darwin')}`, none: `Nenhum sinal de um Android. Se ele já foi liberado, peça para desbloquear a tela: bloqueado, ele pode não responder no Wi-Fi. Na primeira vez, o celular precisa liberar este computador. ${ALLOW_ONCE}` };
