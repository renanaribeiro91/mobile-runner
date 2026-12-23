// @ts-check
import { hear, slotsOf } from '../../contexts/sessions/domain/intents.mjs';
import { bestMatch, fold, label, optionList, resolveTerm, words as wordsOf } from '../../shared/domain/resolution.mjs';
import { LIVE_STATES } from '../../shared/domain/session-states.mjs';
import { defaultEnvironment, isPhysical, projectInPhrase, resolveDevice, resolveProject, onlyPlatform } from './run-session.mjs';

/**
 * What an agent may write instead of the exact field names and values of a tool: the request is understood or answered with a question, never an error.
 * `prepare` returns the arguments the tool takes, with notes to say what was assumed, or the reply (a question) when something is missing or unusable.
 */

const FIELD_WORDS = {
  project: ['projeto', 'proj', 'app', 'aplicativo', 'repo', 'repositorio', 'repositoryid', 'projectid'], platform: ['plataforma', 'plat', 'os', 'so', 'sistema'], environment: ['ambiente', 'env', 'stage', 'estagio'],
  session: ['sessao', 'id', 'sessionid', 'sessaoid', 'idsessao'], device: ['aparelho', 'dispositivo', 'celular', 'deviceid'], ref: ['branch', 'tag', 'sha', 'commit', 'ramo', 'versao'], variant: ['variante', 'marca', 'flavor', 'brand'],
  linkTo: ['ligado', 'ligados', 'links', 'link', 'linked', 'linkedprojects', 'ligacoes', 'projetosligados'], say: ['text', 'pedido', 'prompt', 'request', 'query', 'message', 'frase', 'mensagem', 'texto', 'instrucao', 'comando'],
  items: ['itens', 'categorias', 'o_que'], port: ['porta'], target: ['alvo', 'elemento'], sessions: ['sessoes', 'sessionids', 'ids'], stopped: ['paradas', 'parada'], action: ['acao'], waitSeconds: ['wait', 'espera', 'esperar', 'timeout', 'segundos', 'waitsec', 'timeoutseconds'], source: ['fonte', 'origem'], file: ['arquivo', 'caminho', 'path'], operation: ['operacao', 'instalacao'], planDigest: ['plan', 'digest', 'plandigest'],
};
const ENUM_WORDS = {
  web: ['navegador', 'browser', 'chrome', 'safari', 'firefox', 'site', 'pagina'], android: ['emuladorandroid', 'androidemulator', 'celularandroid'], ios: ['iphone', 'ipad', 'simulador', 'simulator', 'apple', 'iosdevice', 'iphonefisico'],
  local: ['codigo', 'pasta', 'meucodigo', 'proprio'], published: ['publicado', 'publica', 'endereco', 'producao'], tap: ['click', 'clique', 'clicar', 'toque', 'tocar', 'press'], type: ['digitar', 'digite', 'escrever', 'escreva', 'input'], scroll: ['rolar', 'role', 'descer', 'subir'],
  swipe: ['deslizar', 'arrastar'], long_press: ['longpress', 'segurar', 'toquelongo'], clear: ['limpar', 'apagar'], navigate: ['abrir', 'ir', 'goto', 'open'], text: ['texto'], json: ['objeto'],
  http: ['network', 'rede', 'requisicoes', 'requests', 'fetch', 'xhr'], console: ['log', 'logs', 'browser'], build: ['compilacao', 'compilar'], activity: ['agente', 'atividade'], runner: ['sessao'],
};
/** The tools that read `say` themselves; every other tool takes what its fields lack from the words in `hear`. */
export const NATIVE_SAY = new Set(['runner_ask', 'session_run', 'session_logs', 'inspector_storage', 'inspector_sources', 'device_environment']);
/** Tools whose `device` is what they act on: its name is in the phrase, and "emulador" says only what kind it is. */
const SUBJECT_DEVICE = new Set(['devices_boot', 'devices_delete', 'device_view', 'app_install']);
const TRUE = new Set(['true', 'sim', 's', 'yes', 'y', '1', 'verdadeiro', 'ligado']);
const FALSE = new Set(['false', 'nao', 'n', 'no', '0', 'falso', 'desligado']);
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const isObject = (/** @type {unknown} */ value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** @param {string} key @param {Record<string, any>} properties */
function targetField(key, properties) {
  if (key in properties) return key;
  const folded = fold(key);
  return Object.keys(properties).find(name => fold(name) === folded) ?? Object.keys(properties).find(name => /** @type {string[]} */ (/** @type {any} */ (FIELD_WORDS)[name] ?? []).some(word => fold(word) === folded));
}

/** Quantities that a number out of range only makes bigger or smaller than the tool takes: they are brought into range. Every other number (a port, a line, a status, a number of an action) names one thing, and out of range it names nothing. */
const CLAMPED = new Set(['waitSeconds', 'timeoutMs', 'intervalMs', 'durationMs', 'limit', 'maxScrolls', 'maxNodes', 'amount']);
const MIN_ALIAS = 4;

/** An enum value for what was said: the option itself or one of its words, whole; failing that, the longest word of one option that the phrase contains, and only when no other option has one as long. @param {string} wanted @param {any[]} options */
function enumFor(wanted, options) {
  const words = (/** @type {any} */ option) => /** @type {string[]} */ (/** @type {any} */ (ENUM_WORDS)[option] ?? []).map(fold);
  const exact = options.find(option => fold(option) === wanted) ?? options.find(option => words(option).includes(wanted));
  if (exact !== undefined) return exact;
  const hits = options.map(option => ({ option, length: Math.max(0, ...words(option).filter(word => word.length >= MIN_ALIAS && wanted.includes(word)).map(word => word.length)) })).filter(hit => hit.length > 0);
  const longest = Math.max(0, ...hits.map(hit => hit.length));
  const best = hits.filter(hit => hit.length === longest);
  return best.length === 1 ? best[0].option : undefined;
}

/** @param {any} value @param {any} schema @param {string} [field] @returns {{ value: any } | { bad: string }} */
function coerce(value, schema, field) {
  if (!schema || schema.anyOf || schema.oneOf) return { value };
  if (schema.enum) {
    const hit = enumFor(fold(value), schema.enum);
    return hit === undefined ? { bad: `"${value}" (opções: ${schema.enum.join(', ')})` } : { value: hit };
  }
  if (schema.type === 'integer' || schema.type === 'number') {
    const number = typeof value === 'number' ? value : Number(String(value).trim().replace(',', '.').replace(/(ms|s|seg|segundos)$/i, ''));
    if (!Number.isFinite(number)) return { bad: `"${value}" (precisa ser um número)` };
    const whole = schema.type === 'integer' ? Math.round(number) : number;
    const inRange = Math.min(schema.maximum ?? Infinity, Math.max(schema.minimum ?? -Infinity, whole));
    if (inRange !== whole && !CLAMPED.has(field ?? '')) return { bad: `"${value}" (precisa estar entre ${schema.minimum ?? '−∞'} e ${schema.maximum ?? '∞'})` };
    return { value: inRange };
  }
  if (schema.type === 'boolean') {
    if (typeof value === 'boolean') return { value };
    const word = fold(value);
    return TRUE.has(word) ? { value: true } : FALSE.has(word) ? { value: false } : { bad: `"${value}" (sim ou não)` };
  }
  if (schema.type === 'string') return typeof value === 'string' ? { value } : isObject(value) || Array.isArray(value) ? { bad: 'precisa ser um texto' } : { value: String(value) };
  if (schema.type === 'array') {
    const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/\s*(?:,|;|\be\b)\s*/).filter(Boolean) : [value];
    const out = [];
    for (const item of list) { const done = coerce(item, schema.items, field); if ('bad' in done) return done; out.push(done.value); }
    return { value: out };
  }
  if (schema.type === 'object' && schema.properties) {
    if (typeof value === 'string' && schema.required?.length === 1) return { value: { [schema.required[0]]: value } };
    if (!isObject(value)) return { bad: 'precisa ser um objeto' };
    const out = /** @type {Record<string, any>} */ ({});
    for (const [key, item] of Object.entries(value)) {
      const field = targetField(key, schema.properties);
      if (!field) return { bad: `campo "${key}" (aceitos: ${Object.keys(schema.properties).join(', ')})` };
      const done = coerce(item, schema.properties[field], field);
      if ('bad' in done) return { bad: `${field}: ${done.bad}` };
      out[field] = done.value;
    }
    return { value: out };
  }
  return { value };
}

/** @param {any} tool */
const fieldsText = tool => Object.keys(tool.inputSchema.properties).map(name => `${name}${tool.inputSchema.required?.includes(name) ? ' (obrigatório)' : ''}`).join(', ') || 'nenhum';

/** The reply for a request that can't go on: what is missing or unusable, with the real options. @param {any} tool @param {string[]} problems @param {string[]} [help] */
export const question = (tool, problems, help = []) => `Para ${tool.name} falta acertar: ${problems.join('; ')}.${help.length ? `\n${help.join('\n')}` : ''}\nCampos: ${fieldsText(tool)}. Responda com o que falta e chame ${tool.name} de novo.`;

/** @typedef {import('./run-session.mjs').Ask} Ask */

export const isLive = (/** @type {any} */ session) => LIVE_STATES.has(session.state);
export const isEnded = (/** @type {any} */ session) => !LIVE_STATES.has(session.state);

/** What a person calls the platform of a session besides its id: "o celular", "o navegador". */
const PLATFORM_WORDS = { web: 'navegador browser', android: 'celular aparelho', ios: 'iphone celular aparelho' };

/** @param {Record<string, any>} session @param {Map<string, string>} names */
const sessionName = (session, names) => `${names.get(session.repositoryId) ?? ''} ${session.platform} ${session.variant ?? ''}`.trim();

/** @param {Record<string, any>} session @param {Map<string, string>} names */
const sessionLine = (session, names) => `${session.id} (${names.get(session.repositoryId) ?? session.repositoryId}${session.variant ? ` · ${session.variant}` : ''}, ${session.platform}, ${session.state})`;

/** What is said of a session that is not there: the term as the person gave it and the ones that run. @param {string} term @param {any[]} active @param {Map<string, string>} names */
const absent = (term, active, names) => `Não achei a sessão "${term}". ${active.length ? `Em execução:\n${active.map(session => `- ${sessionLine(session, names)}`).join('\n')}` : 'Nenhuma sessão em execução; use session_run para abrir uma.'}`;

/** The session a failed call named, said as the real term with the sessions that run. @param {any} tool @param {any} given @param {(channel: string, payload: object) => Promise<any>} call */
export async function missingSession(tool, given, call) {
  const [key, term] = Object.entries(isObject(given) ? given : {}).find(([name]) => targetField(name, tool.inputSchema.properties) === 'session') ?? [];
  const [sessions, catalog] = await Promise.all([call('session.list', {}), call('catalog.list', {})]).catch(() => [[], []]);
  const names = new Map(/** @type {any[]} */ (catalog).map(project => [project.id, project.manifest?.displayName ?? project.id]));
  const active = /** @type {any[]} */ (sessions).filter(session => LIVE_STATES.has(session.state));
  if (key) return absent(String(term), active, names);
  // No session was named: one went away while the Runner answered, which is not the person's mistake.
  return `Uma sessão deixou de existir no Runner enquanto ele respondia. Chame ${tool.name} de novo.${active.length ? ` Em execução:\n${active.map(session => `- ${sessionLine(session, names)}`).join('\n')}` : ''}`;
}

/** @param {string | undefined} term @param {(channel: string, payload: object) => Promise<any>} call @param {string} [phrase] the whole request, whose words may name the session when `term` does not @param {((session: any) => boolean)[]} [pools] which sessions the tool can use, the first group that has any wins @returns {Promise<{ id: string, note?: string } | { question: string, ask?: Ask }>} */
export async function resolveSession(term, call, phrase, pools = [isLive]) {
  if (term && UUID.test(term)) return { id: term };
  const [sessions, catalog] = await Promise.all([call('session.list', {}), call('catalog.list', {})]);
  const names = new Map(/** @type {any[]} */ (catalog).map(project => [project.id, project.manifest?.displayName ?? project.id]));
  const at = pools.findIndex(fits => /** @type {any[]} */ (sessions).some(fits));
  const active = at < 0 ? [] : /** @type {any[]} */ (sessions).filter(pools[at]);
  const running = active.some(isLive);
  const options = (/** @type {any[]} */ list) => list.map(session => ({ id: session.id, name: sessionName(session, names) }));
  const named = (/** @type {any[]} */ list) => list.map(session => ({ id: session.id, name: `${sessionName(session, names)} ${/** @type {Record<string, string>} */ (PLATFORM_WORDS)[session.platform] ?? ''}`, folder: session.repositoryId }));
  if (!term) {
    const spoken = phrase && active.length > 1 ? bestMatch(phrase, named(active)) : null;
    if (spoken) return { id: spoken.id, note: `Usei a sessão ${sessionLine(active.find(session => session.id === spoken.id), names)} pelo que você disse.` };
    if (active.length === 1) return { id: active[0].id, note: `Usei a sessão ${sessionLine(active[0], names)}, a única ${running ? 'em execução' : 'que serve'}.` };
    if (!active.length) return { question: 'Não há sessão em execução. Para abrir uma, use session_run com o pedido da pessoa (o app, a plataforma e, se for o caso, o projeto ligado).' };
    // Reading what already ended, with nothing running, is about the last one; an action on an ended session still asks which.
    if (at > 0 && !running) {
      const last = active.reduce((latest, session) => String(session.createdAt ?? '') > String(latest.createdAt ?? '') ? session : latest);
      return { id: last.id, note: `Nada está em execução: usei a última sessão, ${sessionLine(last, names)}.` };
    }
    return { question: `${running ? 'Há mais de uma sessão em execução' : 'Mais de uma sessão serve'}. Qual delas?\n${active.map(session => `- ${sessionLine(session, names)}`).join('\n')}\nChame de novo com session.`, ask: { field: 'session', options: options(active) } };
  }
  for (const pool of [active, sessions]) {
    const found = resolveTerm(term, named(pool));
    if ('item' in found) return { id: found.item.id, ...(found.item.id === term ? {} : { note: `Usei a sessão ${found.item.id} para "${term}".` }) };
    if ('many' in found) return { question: `"${term}" combina com mais de uma sessão. Qual delas?\n${found.many.slice(0, 8).map(item => `- ${sessionLine(pool.find(session => session.id === item.id), names)}`).join('\n')}\nChame de novo com o id.`, ask: { field: 'session', options: options(found.many.slice(0, 8).map(item => pool.find(session => session.id === item.id))) } };
    const near = bestMatch(term, named(pool));
    if (near) return { id: near.id, note: `Usei a sessão ${near.id} para "${term}".` };
  }
  return { question: absent(term, active, names) };
}

/** The device whose whole name (or id, or its name without the version in parentheses) the phrase says, the longest when one name holds another ("Pixel 7" in "Pixel 7 Pro"); none when no device is named or two are. @param {string} phrase @param {string} platform @param {(channel: string, payload: object) => Promise<any>} call */
async function deviceNamedIn(phrase, platform, call) {
  const said = new Set(wordsOf(phrase));
  const devices = /** @type {any[]} */ (await call('devices.list', { platform }).catch(() => []));
  const hits = devices.map(device => ({ id: device.id, size: Math.max(0, ...[device.name, String(device.name ?? '').replace(/\(.*?\)/g, ' '), String(device.id).replace(/^avd:/, '')].filter(Boolean).map(name => wordsOf(name)).filter(parts => parts.length && parts.every(part => said.has(part))).map(parts => parts.length)) })).filter(hit => hit.size > 0);
  const longest = Math.max(0, ...hits.map(hit => hit.size));
  const best = hits.filter(hit => hit.size === longest);
  return best.length === 1 ? best[0].id : undefined;
}

/** The options a missing field can take, from the Runner: the lines that say them and the choices when one pick is enough. @param {string} field @param {any} schema @param {any} args @param {(channel: string, payload: object) => Promise<any>} call @param {any} tool @returns {Promise<{ lines: string[], options?: { id: string, name?: string }[] }>} */
async function optionsFor(field, schema, args, call, tool) {
  const known = tool.choices?.[field];
  if (known) return { lines: [`${field}: ${optionList(known)}`], options: known };
  if (schema?.enum) return { lines: [`${field}: ${schema.enum.join(', ')}`], options: schema.enum.map((/** @type {string} */ id) => ({ id })) };
  if (field === 'project') { const projects = /** @type {any[]} */ (await call('catalog.list', {})); const options = projects.map(project => ({ id: project.id, name: project.manifest?.displayName })); return { lines: [`Projetos: ${optionList(options)}`], options }; }
  if (field === 'environment' && args.project) {
    const options = await call('session.options', { repositoryId: args.project, sourceMode: 'local' }).catch(() => null);
    const names = options?.contract?.names?.environments ?? {};
    const choices = Object.keys(options?.stages ?? {}).map(id => ({ id, name: names[id] }));
    return choices.length ? { lines: [`Ambientes de ${args.project}: ${optionList(choices)}`], options: choices } : { lines: [] };
  }
  if (field === 'device' && ['android', 'ios'].includes(args.platform)) {
    const devices = /** @type {any[]} */ (await call('devices.list', { platform: args.platform }).catch(() => []));
    return { lines: [`Aparelhos (${args.platform}): ${devices.length ? optionList(devices) : 'nenhum'}`], options: devices };
  }
  if (field === 'planDigest') return { lines: ['planDigest vem de session_plan: chame session_plan com project, environment e platform e use o digest dele.'] };
  return { lines: [] };
}

/**
 * @param {any} tool @param {Record<string, any>} given @param {(channel: string, payload: object) => Promise<any>} call
 * @returns {Promise<{ args: Record<string, any>, notes: string[] } | { reply: string, args?: Record<string, any>, ask?: Ask }>}
 */
export async function prepare(tool, given, call) {
  const properties = tool.inputSchema.properties;
  const notes = /** @type {string[]} */ ([]);
  const problems = /** @type {string[]} */ ([]);
  const args = /** @type {Record<string, any>} */ ({});
  for (const [key, value] of Object.entries(isObject(given) ? given : {})) {
    // An empty value is a real one to store (localStorage), not a missing field.
    if (value === undefined || value === null || (value === '' && key !== 'value')) continue;
    const field = targetField(key, properties);
    if (!field) { problems.push(`o campo "${key}" não existe aqui e não consegui ligá-lo a nenhum campo`); continue; }
    if (field in args) { problems.push(`"${key}" repete o campo ${field}`); continue; }
    const done = coerce(value, properties[field], field);
    if ('bad' in done) { problems.push(`${field}: ${done.bad}`); continue; }
    args[field] = done.value;
    if (field !== key && fold(field) !== fold(key)) notes.push(`Li "${key}" como ${field}.`);
  }
  if (problems.length) return { reply: question(tool, problems) };
  const isRun = tool.name === 'session_run';
  const phrase = typeof args.say === 'string' ? args.say : undefined;
  let spokenEnvironment = false;
  if (phrase !== undefined && !NATIVE_SAY.has(tool.name)) {
    delete args.say;
    const { slots, fields } = hear(tool.name, phrase);
    const heard = { platform: slots.platform, ref: slots.ref, device: SUBJECT_DEVICE.has(tool.name) ? undefined : slots.device, environment: slots.environment, port: slots.port, url: slots.url, ...(slots.path ? { ['file' in properties ? 'file' : 'path']: slots.path } : {}), ...fields };
    const understood = /** @type {string[]} */ ([]);
    spokenEnvironment = false;
    for (const [field, value] of Object.entries(heard)) {
      if (value === undefined || value === '' || (Array.isArray(value) && !value.length) || !(field in properties)) continue;
      const done = coerce(value, properties[field], field);
      if ('bad' in done) continue;
      const shown = typeof done.value === 'string' ? done.value : JSON.stringify(done.value);
      if (args[field] === undefined) { args[field] = done.value; understood.push(`${field} ${shown}`); if (field === 'environment') spokenEnvironment = true; }
      else if (JSON.stringify(args[field]) !== JSON.stringify(done.value)) notes.push(`Na frase vi ${field} ${shown}, mas o campo ${field} já diz outra coisa: vale o campo.`);
    }
    if (understood.length) notes.push(`Entendi da frase: ${understood.join('; ')}.`);
  }
  const reply = (/** @type {string} */ text, /** @type {Ask | undefined} */ ask) => ({ reply: text, args: { ...args }, ...(ask && ask.options.length > 1 ? { ask } : {}) });
  if ('project' in properties && !['session_link', 'session_run'].includes(tool.name) && !('session' in properties)) {
    if (!args.project && phrase) args.project = await projectInPhrase(phrase, call);
    if (args.project) {
      const found = await resolveProject(args.project, call);
      if ('question' in found) return reply(found.question, found.ask);
      if (found.id !== args.project) notes.push(`Usei o projeto ${found.id} para "${args.project}".`);
      args.project = found.id;
    }
  }
  if ('linkTo' in properties && !isRun && args.linkTo) {
    for (const link of args.linkTo) {
      const found = await resolveProject(link.project, call);
      if ('question' in found) return reply(found.question, found.ask);
      link.project = found.id;
    }
  }
  if (spokenEnvironment && args.project) {
    const { options = [] } = await optionsFor('environment', properties.environment, args, call, tool);
    const found = resolveTerm(args.environment, options);
    if ('item' in found) args.environment = found.item.id;
    else return reply(`O ambiente "${args.environment}" não existe em ${args.project}. Ambientes: ${optionList(options)}. Qual deles?`, { field: 'environment', options });
  }
  if ('platform' in properties && args.project && !args.platform && (tool.inputSchema.required?.includes('platform') || tool.fillsEnvironment)) {
    const onlyOne = await onlyPlatform(args.project, properties.platform, call);
    if (onlyOne) { args.platform = onlyOne; notes.push(`Usei a plataforma ${onlyOne}, a única do projeto.`); }
  }
  if ('environment' in properties && args.project && !args.environment && (tool.inputSchema.required?.includes('environment') || tool.fillsEnvironment)) {
    const { options = [] } = await optionsFor('environment', properties.environment, args, call, tool);
    const chosen = defaultEnvironment(options);
    if (chosen) { args.environment = chosen.id; notes.push(`Usei o ambiente ${label(chosen)}, ${options.length === 1 ? 'o único' : 'o de desenvolvimento'}.`); }
  }
  if (SUBJECT_DEVICE.has(tool.name) && !args.device && phrase) {
    const named = await Promise.all((['android', 'ios'].includes(args.platform) ? [args.platform] : ['android', 'ios']).map(async platform => ({ platform, device: await deviceNamedIn(phrase, platform, call) })));
    const [only, ...others] = named.filter(item => item.device);
    if (only && !others.length) { args.device = only.device; if (!args.platform && 'platform' in properties) args.platform = only.platform; }
    else if (tool.deviceFits && ['android', 'ios'].includes(args.platform)) {
      const physical = slotsOf(phrase).device;
      const fits = /** @type {any[]} */ (await call('devices.list', { platform: args.platform }).catch(() => [])).filter(device => tool.deviceFits(device) && (physical === 'físico' ? isPhysical(device) : physical ? !isPhysical(device) : true));
      if (fits.length === 1) { args.device = fits[0].id; notes.push(`Usei o aparelho ${fits[0].name ?? fits[0].id}, o único que serve.`); }
    }
  }
  if ('device' in properties && !isRun && args.device && ['android', 'ios'].includes(args.platform)) {
    const found = await resolveDevice(args.device, args.platform, call);
    if ('question' in found) return reply(found.question, found.ask);
    args.device = found.id;
  }
  if ('session' in properties && !isRun && !(tool.sessionOptional && !args.session && args.project)) {
    const found = await resolveSession(args.session, call, phrase, tool.sessionPools);
    if ('question' in found && (!tool.sessionOptional || args.session)) return reply(found.question, found.ask);
    if ('id' in found) { if (found.note) notes.push(found.note); args.session = found.id; }
  }
  const missing = /** @type {string[]} */ ([...(tool.inputSchema.required ?? []), ...(tool.requiredWhen?.(args) ?? [])]).filter(field => (args[field] === undefined || (Array.isArray(args[field]) && !args[field].length)) && !(field === 'say'));
  const oneOf = tool.inputSchema.oneOf && !args.say && !(args.kind && args.op) ? ['say (o pedido em palavras) ou kind e op'] : [];
  if (missing.length || oneOf.length) {
    const found = await Promise.all(missing.map(field => optionsFor(field, properties[field], args, call, tool)));
    const only = missing.length === 1 && !oneOf.length ? { field: missing[0], options: found[0].options ?? [] } : undefined;
    return reply(question(tool, [...missing.map(field => `falta ${field}`), ...oneOf.map(item => `falta ${item}`)], found.flatMap(item => item.lines)), only);
  }
  return { args, notes };
}

/** A form mistake the tool itself found (a code the person never sees as a failure): said as a question. @param {any} tool @param {any} error @param {(channel: string, payload: object) => Promise<any>} call @param {any} [given] */
export async function formQuestion(tool, error, call, given) {
  if (error?.code === 'SESSION_NOT_FOUND') return missingSession(tool, given, call);
  const reason = typeof error?.reason === 'string' ? ` ${error.reason}` : '';
  return question(tool, [`o pedido não bastou para ${tool.name}${reason}`]);
}
export const FORM_CODES = new Set(['ARGUMENT_INVALID', 'COMMAND_INVALID', 'DEVICE_SELECTION_REQUIRED', 'SESSION_NOT_FOUND']);
