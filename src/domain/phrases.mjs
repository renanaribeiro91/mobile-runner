// @ts-check
/**
 * The person's own words, in Portuguese or English, as the tools' arguments: "deixa sem internet", "o que tem no banco", "o que deu erro". Each reader returns what it
 * understood, or the real options when the words fit nothing or several things; it never fails mute.
 */

/** Lowercase without accents or extra marks, so "Notificação" and "notificacao" read the same. @param {string} text */
export const words = text => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9:/.,+\-@_ ]+/g, ' ').replace(/\s+/g, ' ').trim();
const has = (/** @type {string} */ said, /** @type {RegExp} */ pattern) => pattern.test(said);
/** @typedef {{ kind: string, op: string, params?: Record<string, any> }} Step */

const PLACES = [[/sao paulo|\bsp\b/, -23.5505, -46.6333, 'São Paulo'], [/nova york|new york|\bnyc\b/, 40.7128, -74.006, 'Nova York'], [/lisboa|lisbon/, 38.7223, -9.1393, 'Lisboa']];
const PERMISSIONS = [[/camera|camara/, 'camera'], [/microfone|microphone|\bmic\b/, 'microphone'], [/localizacao|location/, 'location'], [/contatos|contacts/, 'contacts'], [/fotos|photos|galeria/, 'photos'], [/calendario|calendar/, 'calendar']];

/** The options a person can ask for on the device, for an answer that cannot pick one. */
export const ENVIRONMENT_EXAMPLES = ['deixa sem internet', 'internet lenta', 'volta a rede', 'fonte grande', 'fonte normal', 'gira a tela', 'deixa em pé',
  'mande uma notificação', 'biometria reconhecida', 'abre o link https://…', 'estou em São Paulo', 'tira a localização', 'dá permissão de câmera', 'reinicia o app', 'limpa os dados do app'];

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
  if (has(said, /gira|girar|rotaciona|rotate|deita|deitado|landscape|horizontal/)) found.push([{ kind: 'system', op: 'rotation', params: { orientation: 'landscape' } }]);
  else if (has(said, /em pe|portrait|vertical|desgira/)) found.push([{ kind: 'system', op: 'rotation', params: { orientation: 'portrait' } }]);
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

/**
 * What to read from the app's storage for a request in plain words.
 * @param {string} text @returns {{ kind: string, action?: string } | { options: string[] }}
 */
export function interpretStorage(text) {
  const said = words(text);
  const kinds = [];
  if (has(said, /local ?storage|armazenamento local/)) kinds.push('local');
  if (has(said, /session ?storage|armazenamento da sessao/)) kinds.push('session');
  if (has(said, /cookie|biscoito/)) kinds.push('cookies');
  if (has(said, /indexed ?db|indexeddb/)) kinds.push('indexeddb');
  if (has(said, /sqlite|banco|database|tabela|table|\bdb\b|sql/)) kinds.push('sqlite');
  if (kinds.length === 1) return { kind: kinds[0], ...(kinds[0] === 'sqlite' || kinds[0] === 'indexeddb' ? { action: 'databases' } : {}) };
  return { options: ['mostra o localStorage', 'mostra o sessionStorage', 'mostra os cookies', 'o que tem no IndexedDB', 'o que tem no banco (SQLite do app)'] };
}

/**
 * Log filters for a request in plain words ("o que deu erro", "as chamadas que falharam", "o log do app").
 * @param {string} text @returns {{ filters: Record<string, any> } | { options: string[] }}
 */
export function interpretLogs(text) {
  const said = words(text);
  /** @type {Record<string, any>} */
  const filters = {};
  const request = has(said, /chamada|requisicao|request|rede|network|api|http/);
  if (has(said, /falh|erro|error|quebr|deu ruim|fail|broke|problem/)) {
    if (request) Object.assign(filters, { channel: ['http'], statusMin: 400 });
    else filters.severity = 'error';
  } else if (has(said, /aviso|warning|warn/)) filters.severity = 'warn';
  else if (request) filters.channel = ['http'];
  if (has(said, /nativ|logcat|sistema|native/)) filters.channel = ['android', 'ios'];
  else if (has(said, /console|do app|app log/) && !request) filters.channel = ['console'];
  else if (has(said, /build|compil/)) filters.channel = ['build'];
  if (has(said, /agente|o que (o claude|voce) fez|activity/)) filters.channel = ['activity'];
  if (Object.keys(filters).length) return { filters };
  return { options: ['o que deu erro', 'as chamadas que falharam', 'os avisos', 'as requisições', 'o log do app (console)', 'o log nativo do aparelho', 'o que o agente fez'] };
}

/** The reply that lists what can be asked when the words fit nothing. @param {string} said @param {string[]} options */
export const optionsText = (said, options) => `Não entendi (${said}). Dá para pedir, por exemplo:\n${options.map(option => `- ${option}`).join('\n')}`;

/**
 * What to do in the Fontes tab for a request in plain words ("põe um breakpoint na linha 40 do app.js", "roda isso no app: document.title", "continua").
 * @param {string} text @returns {{ request: Record<string, any> } | { options: string[] }}
 */
export function interpretSources(text) {
  const said = words(text);
  const file = text.match(/(?:do|no|em|de|of|in|at)\s+(?:arquivo\s+)?([\w./-]+\.(?:m?js|ts|tsx|jsx|html))/i)?.[1] ?? text.match(/([\w./-]+\.(?:m?js|ts|tsx|jsx))/i)?.[1];
  const line = Number(said.match(/linha\s+(\d+)|line\s+(\d+)|:(\d+)\b/)?.slice(1).find(Boolean));
  if (has(said, /(tira|remove|apaga|limpa|delete|clear)\b.*breakpoint/)) return file ? { request: { action: 'breakpoint_remove', url: file, ...(line ? { line } : {}) } } : { options: SOURCES_EXAMPLES };
  if (has(said, /breakpoint|ponto de parada|para na linha|pausa na linha|break at/)) return file && line ? { request: { action: 'breakpoint_set', url: file, line } } : { options: SOURCES_EXAMPLES };
  const run = text.match(/(?:roda|rode|executa|execute|avalia|run|eval(?:uate)?)\s+(?:isso|this|that)?\s*(?:no console|no app|na pagina|na página|in the console|in the app)?\s*[:\-]\s*([\s\S]+)$/i)?.[1];
  if (run) return { request: { action: 'evaluate', expression: run.trim() } };
  if (has(said, /continua|segue|retoma|resume|continue|play/)) return { request: { action: 'resume' } };
  if (has(said, /entra na funcao|step into|passo para dentro/)) return { request: { action: 'step_into' } };
  if (has(said, /sai da funcao|step out|passo para fora/)) return { request: { action: 'step_out' } };
  if (has(said, /proximo passo|passo a passo|step over|next step|proxima linha|\bnext\b/)) return { request: { action: 'step_over' } };
  if (has(said, /\bpausa|\bpara a pagina|\bpause\b|\bbreak\b/)) return { request: { action: 'pause' } };
  if (has(said, /codigo|fonte|source|conteudo/) && file) return { request: { action: 'source', url: file } };
  if (has(said, /scripts|arquivos js|que arquivos|quais arquivos|list.*(files|scripts)/)) return { request: { action: 'scripts' } };
  return { options: SOURCES_EXAMPLES };
}
const SOURCES_EXAMPLES = ['lista os scripts', 'mostra o código do app.js', 'põe um breakpoint na linha 40 do app.js', 'tira o breakpoint do app.js', 'pausa', 'continua', 'próximo passo', 'roda isso no app: document.title'];
