// @ts-check
import { PLACES, PERMISSIONS, ENVIRONMENT_EXAMPLES } from './phrases.constants.mjs';
import { words, has } from './phrases.mjs';

/** @typedef {{ kind: string, op: string, params?: Record<string, any> }} Step */

/**
 * What to do on the device for a request in plain words; several things in one request run in order.
 * @param {string} text @returns {{ steps: Step[], understood: string } | { options: string[], said: string }}
 */
export function interpretEnvironment(text) {
  const said = words(text);
  /** @type {Step[][]} */
  const found = [];
  const url = text.match(/https?:\/\/\S+/)?.[0];
  if (url && has(said, /abr|open|link|url|deep/)) found.push([{ kind: 'app', op: 'open_url', params: { url } }]);
  if (has(said, /sem (internet|rede|conexao)|offline|modo aviao|airplane|no (internet|network|connection)|desliga (a )?(internet|rede)|corta (a )?(internet|rede)/)) found.push([{ kind: 'network', op: 'offline', params: { enabled: true } }]);
  else if (has(said, /volta (a )?(internet|rede)|rede normal|internet normal|online|back online|restaura (a )?(rede|internet)|reset network|liga (a )?(internet|rede)/)) found.push([{ kind: 'network', op: 'reset' }]);
  else if (has(said, /(internet|rede|network|conexao|connection) (lenta|devagar|ruim|slow)|slow (internet|network|connection)|\b[23]g\b|\bedge\b|\blte\b|throttle/))
    found.push([{ kind: 'network', op: 'throttle', params: { profile: has(said, /\b2g\b|edge/) ? 'edge' : has(said, /lte|\b4g\b/) ? 'lte' : 'umts' } }]);
  if (has(said, /wifi|wi-fi/) && has(said, /desliga|desligar|off|disable/)) found.push([{ kind: 'network', op: 'wifi', params: { enabled: false } }]);
  else if (has(said, /wifi|wi-fi/) && has(said, /liga|ligar|on\b|enable/)) found.push([{ kind: 'network', op: 'wifi', params: { enabled: true } }]);
  if (has(said, /(fonte|letra|texto|font|text) (grande|maior|big|large)|(aumenta|increase) (a )?(fonte|letra|font)/)) found.push([{ kind: 'environment', op: 'font_scale', params: { scale: 1.5 } }]);
  else if (has(said, /(fonte|letra|texto|font|text) (pequena|menor|small)|(diminui|decrease) (a )?(fonte|letra|font)/)) found.push([{ kind: 'environment', op: 'font_scale', params: { scale: 0.85 } }]);
  else if (has(said, /(fonte|letra|texto|font|text) (normal|padrao|default)/)) found.push([{ kind: 'environment', op: 'font_scale', params: { scale: 1 } }]);
  if (has(said, /notificacao|notification|push/)) found.push([{ kind: 'system', op: 'notification', params: { text: text.match(/[:"“]\s*([^"”]+)["”]?\s*$/)?.[1]?.trim() || 'Notificação de teste' } }]);
  if (has(said, /biometria|digital|face ?id|touch ?id|fingerprint|biometric/)) found.push([{ kind: 'system', op: 'biometric', params: { action: has(said, /recusa|nega|falha|errad|fail|reject|remove/) ? 'remove' : 'touch' } }]);
  const place = PLACES.find(([pattern]) => has(said, /** @type {RegExp} */ (pattern)));
  const coordinates = said.match(/(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)/);
  if (has(said, /(tira|remove|limpa|sem|clear|reset) (a )?(localizacao|location|gps)/)) found.push([{ kind: 'location', op: 'clear' }]);
  else if (place && has(said, /estou|localizacao|location|gps|em |in /)) found.push([{ kind: 'location', op: 'set', params: { latitude: /** @type {number} */ (place[1]), longitude: /** @type {number} */ (place[2]) } }]);
  else if (coordinates && has(said, /localizacao|location|gps|coordenada/)) found.push([{ kind: 'location', op: 'set', params: { latitude: Number(coordinates[1]), longitude: Number(coordinates[2]) } }]);
  const permission = PERMISSIONS.find(([pattern]) => has(said, /** @type {RegExp} */ (pattern)));
  if (has(said, /permissao|permission|permite|permitir|allow/) && permission) found.push([{ kind: 'permissions', op: has(said, /tira|retira|revoga|remove|nega|revoke|deny/) ? 'revoke' : 'grant', params: { permission: permission[1] } }]);
  else if (has(said, /(restaura|reseta|reset|limpa).*(permissoes|permissions)/)) found.push([{ kind: 'permissions', op: 'reset' }]);
  if (has(said, /(limpa|apaga|clear|wipe).*(dados|data|cache)/)) found.push([{ kind: 'app', op: 'clear_data' }]);
  else if (has(said, /(reinicia|reabre|restart|relaunch)/)) found.push([{ kind: 'app', op: 'terminate' }, { kind: 'app', op: 'launch' }]);
  else if (has(said, /(fecha|encerra|close|kill|terminate) (o )?app/)) found.push([{ kind: 'app', op: 'terminate' }]);
  else if (has(said, /(abre|abrir|open|launch|inicia) (o )?app/)) found.push([{ kind: 'app', op: 'launch' }]);
  else if (has(said, /desinstala|uninstall|remove o app/)) found.push([{ kind: 'app', op: 'uninstall' }]);
  if (found.length) return { steps: found.flat(), understood: text.trim() };
  return { options: ENVIRONMENT_EXAMPLES, said: 'nada que eu reconheça' };
}
