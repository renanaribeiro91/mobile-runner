// @ts-check
import { interpretEnvironment, interpretLogs, interpretSources, interpretStorage, optionsText } from './shared/domain/phrases.mjs';
import { spawn } from './shared/process/child.mjs';
import { access, readFile } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CLEANUP_ITEMS, OLD_ITEM } from './shared/domain/disk-groups.mjs';
import { errorMessages } from './shared/domain/error-messages.mjs';
import { bestMatch, optionList, resolveTerm } from './shared/domain/resolution.mjs';
import { kindLabel, sessionCode } from './contexts/projects/domain/version-label.mjs';
import { APP_STATUS_NOTICES, APP_STATUS_OPS } from './contexts/sessions/domain/app-status.mjs';
import { DEVICE_OPS, ENVIRONMENT_KINDS, paramsSchema } from './contexts/devices/domain/device-ops.mjs';
import { timeouts } from './shared/domain/ipc-timeouts.mjs';
import { LIVE_STATES, hasEnded, isUncertain } from './shared/domain/session-states.mjs';
import { APP_PATH_FILE, dataDir } from './shared/files/paths.mjs';
import { agentSocketPath } from './contexts/agents/infrastructure/agent-socket.mjs';
import { resolveBinary } from './shared/process/resolve-binary.mjs';
import { askRunner } from './mcp-ask.mjs';
import { linkSource, notOpenedText, runnablePlatforms, runSession } from './mcp-run.mjs';
import { actText, actionFields, elementRef, flowText, waitFields, waitText } from './mcp-screen.mjs';
import { FORM_CODES, formQuestion, isEnded, isLive, prepare } from './mcp-tolerance.mjs';

const PROTOCOL_VERSION = '2025-06-18';
const INSTRUCTIONS = `Mobile Runner roda, controla e observa os apps cadastrados da pessoa em navegador, Android e iPhone, com logs, rede e evidências. Qualquer pedido pode ir em say, nas palavras da pessoa: runner_ask aceita tudo ("roda a loja no android", "mostra os erros de rede", "toca em Entrar", "libera espaço") e cada ferramenta também lê say. Se faltar algo ou houver dúvida, a resposta é uma pergunta com as opções numeradas e o valor a reenviar: pergunte à pessoa com a sua ferramenta de pergunta e chame de novo com a resposta.

Para usar o app: session_run, device_observe, device_flow (vários passos), device_act e device_wait (use e não guarde as credenciais que a pessoa passou), session_capture para provar, session_logs e session_request para erros e rede. Não edite arquivos dos projetos nem troque endereços. O que apaga dados ou muda a máquina só acontece depois do sim da pessoa na janela do Runner.`;
const CALL_TIMEOUT_MS = 5 * 60 * 1000;
/** A call waits at least 5 min and as long as the window waits for the same channel. */
export const callTimeout = channel => Math.max(CALL_TIMEOUT_MS, timeouts[channel] ?? 0);
const LAUNCH_DEADLINE_MS = 30000;
const LAUNCH_POLL_MS = 250;
const APP_NAME = 'Mobile Runner.app';
const agentMessages = {
  RUNNER_NOT_OPEN: 'O Mobile Runner não respondeu. Abra o Mobile Runner e peça de novo.',
  RUNNER_NOT_INSTALLED: 'O Mobile Runner não está instalado neste computador, então não foi possível abri-lo sozinho. Instale-o com scripts/install.sh e peça de novo.',
  RUNNER_DID_NOT_START: 'O Mobile Runner não abriu a tempo. Abra o Mobile Runner à mão, espere a janela aparecer e peça de novo.',
  SESSION_NOT_LIVE: 'A sessão não está em execução. Veja o estado com sessions_list.',
  DEVICE_CLOSE_RESTART_REQUIRED: 'O emulador só perde a janela se reiniciar: ele reinicia sem janela e o app abre de novo. Se a pessoa concorda, chame device_close_outside de novo com restart: true.',
  DEVICE_RESTART_REQUIRED: 'O emulador só mostra a janela se reiniciar: ele reinicia com janela e o app é instalado de novo. Se a pessoa concorda, chame device_open_outside de novo com restart: true.',
  SCREENSHOT_UNAVAILABLE: 'Não há print guardado e a tela não pôde ser capturada agora. Se o aparelho estiver bloqueado, peça para a pessoa desbloqueá-lo e chame session_capture.',
  CAPTURE_UNSUPPORTED: 'O Runner não grava vídeo deste aparelho por aqui. Para o print, use session_capture; para o vídeo, Gravar na janela do Runner.',
  RECORDING_ALREADY_RUNNING: 'Já há uma gravação nesta sessão. Use session_record_stop para encerrar.',
  RECORDING_NOT_RUNNING: 'Não há gravação em andamento nesta sessão. Use session_record_start.',
  RECORDING_FAILED: 'A gravação não gerou vídeo. Confira se o aparelho continua conectado e tente de novo.',
  DISK_SPACE_CRITICAL: 'Menos de 5 GB livres: a gravação não começou, porque o vídeo ficaria incompleto se o disco enchesse. Peça à pessoa para liberar espaço em Ajustes (Liberar espaço) e chame session_record_start de novo.',
  DISK_FULL: 'O disco está cheio e o arquivo não foi salvo. Peça à pessoa para liberar espaço em Ajustes (Liberar espaço) e tente de novo.',
  RERUN_UNAVAILABLE: 'Essa sessão não guardou as escolhas para rodar de novo. Use session_plan e session_start.',
  REQUEST_NOT_FOUND: 'Essa requisição não está mais disponível. Veja os ids em session_logs.',
  AGENT_CONTROL_OFF: 'O controle pelo agente está desligado nesta sessão. Peça para a pessoa ligar a chave "Controle pelo agente" na sessão.',
  STALE_REF: 'Esse elemento não está mais na tela. Observe a tela de novo com device_observe e use as referências novas.',
  DEVICE_OPERATION_FAILED: 'O aparelho ou o navegador recusou a mudança. Veja o motivo, confira com device_capabilities se esta operação existe aqui e tente de novo.',
  WEB_COMMAND_DENIED: 'O Runner recusou um comando do navegador que não está na lista permitida. Use as ações de device_act.',
  NOTIFICATION_OVER_APP: 'Uma notificação está cobrindo o topo do app e não saiu sozinha. Nada foi tocado. Espere ela sair e tente de novo.',
  TYPE_NO_EFFECT: 'O texto foi enviado, mas o campo não mudou. Leia a tela com device_observe: o campo pode estar bloqueado, já estar cheio ou não ser o que está com o teclado.',
  TARGET_COVERED: 'O elemento está coberto pelo teclado ou fora da tela, e o Runner não conseguiu liberá-lo. Nada foi tocado. Role até o elemento (device_act scroll) ou feche o teclado e leia a tela de novo com device_observe.',
  OPERATION_UNSUPPORTED: 'Esta operação não existe neste aparelho ou navegador. Use device_capabilities para saber o que funciona.',
  CONFIRMATION_REQUIRED: 'Esta ação precisa da aprovação da pessoa no Mobile Runner, que mostra o pedido na janela. Espere a pessoa permitir e repita a ação com o código recebido; se ela cancelar, não insista.',
  ARGUMENT_INVALID: 'Argumentos inválidos para a ferramenta. Confira os campos e os formatos.',
  INSPECTOR_UNAVAILABLE: 'O inspetor não lê esta página neste aparelho (veja o motivo): repetir não muda nada. As outras ferramentas do inspetor continuam valendo.',
  INSPECTOR_FAILED: 'A página do app não respondeu ao inspetor. Chame a ferramenta de novo; se repetir, abra o app de novo.',
  WDA_UNAVAILABLE: 'O controle do iPhone não respondeu (veja o motivo). Se ele ainda está abrindo, espere uns segundos e repita a ação. Se não, chame device_capabilities com retry: true, que recomeça o controle; se voltar a falhar, peça à pessoa para desbloquear o iPhone e ligar o cabo.',
  VIEW_UNAVAILABLE: 'Este aparelho não mostra a tela sem uma sessão (veja o motivo em devices_list, campo view). Rode uma sessão nele para ver a tela.',
};

class ToolError extends Error {
  /** @param {string} code */
  constructor(code) { super(code); this.code = code; }
}

/**
 * One request to the Runner core, no recovery. Rejects with `unreachable` when nothing listens on the socket.
 * @param {string} channel @param {object} payload @param {string} root @param {number} [deadlineMs]
 */
export function connectOnce(channel, payload, root, deadlineMs = callTimeout(channel)) {
  return new Promise((resolve, reject) => {
    const connection = net.createConnection(agentSocketPath(root));
    let buffer = '';
    let connected = false;
    const finish = (/** @type {(value: any) => void} */ settle, /** @type {any} */ value) => { clearTimeout(timer); connection.destroy(); settle(value); };
    // A slow answer from an open Runner is not a closed one: the action may still finish, and repeating it blindly would do it twice.
    const timer = setTimeout(() => finish(reject, new ToolError(connected ? 'CORE_TIMEOUT' : 'RUNNER_NOT_OPEN')), deadlineMs);
    connection.setEncoding('utf8');
    connection.once('connect', () => { connected = true; connection.write(JSON.stringify({ id: 1, channel, payload, ...(channel === 'agents.profile' ? { quiet: true } : {}) }) + '\n'); });
    connection.on('error', (/** @type {any} */ error) => finish(reject, Object.assign(new ToolError('RUNNER_NOT_OPEN'), { unreachable: !connected && (error.code === 'ENOENT' || error.code === 'ECONNREFUSED') })));
    connection.on('close', () => finish(reject, new ToolError('RUNNER_NOT_OPEN')));
    connection.on('data', chunk => {
      buffer += chunk;
      const end = buffer.indexOf('\n');
      if (end < 0) return;
      try {
        const response = JSON.parse(buffer.slice(0, end));
        if (response.ok) finish(resolve, response.result); else finish(reject, Object.assign(new ToolError(response.error?.code ?? 'RUNNER_IO_FAILURE'), typeof (response.error?.reason ?? response.error?.problem) === 'string' ? { reason: response.error.reason ?? response.error.problem } : {}, typeof response.error?.cause === 'string' ? { cause: response.error.cause } : {}));
      } catch { finish(reject, new ToolError('RUNNER_IO_FAILURE')); }
    });
  });
}

/** The app opens with the same data folder the agent was configured with, so both talk through the same socket. */
export const openArguments = (bundle, env = process.env) => ['-g', ...(env.MR_DATA_DIR ? ['--env', `MR_DATA_DIR=${env.MR_DATA_DIR}`] : []), bundle];

/** Windows and Linux: the program the app wrote down when it configured the agent. Never opened there, or moved since, the person opens it. */
async function openProgram(root) {
  const program = (await readFile(path.join(root, APP_PATH_FILE), 'utf8').catch(() => '')).trim();
  if (!path.isAbsolute(program) || !await access(program).then(() => true, () => false)) throw new ToolError('RUNNER_NOT_OPEN');
  const { ELECTRON_RUN_AS_NODE: _node, ...env } = process.env;
  await new Promise((resolve, reject) => {
    const child = spawn(program, [], { detached: true, shell: false, stdio: 'ignore', env });
    child.once('error', () => reject(new ToolError('RUNNER_DID_NOT_START')));
    child.once('spawn', () => { child.unref(); resolve(undefined); });
  });
}

/** Opens the installed app in the background; the app's single-instance lock keeps it from starting a second core. */
export async function openApp(appsDir = process.env.MR_APPS_DIR, platform = process.platform, root = dataDir) {
  if (platform !== 'darwin') return openProgram(root);
  // Where the installer put it (install.json), then the two folders it can choose.
  const installed = appsDir ? null : await readFile(path.join(dataDir, 'install.json'), 'utf8').then(text => JSON.parse(text).appPath, () => null);
  const candidates = appsDir ? [path.join(appsDir, APP_NAME)]
    : [...(typeof installed === 'string' ? [installed] : []), path.join('/Applications', APP_NAME), path.join(os.homedir(), 'Applications', APP_NAME)];
  let bundle = null;
  for (const candidate of candidates) if (await access(candidate).then(() => true, () => false)) { bundle = candidate; break; }
  const open = await resolveBinary('open').catch(() => null);
  if (!open || !bundle) throw new ToolError('RUNNER_NOT_INSTALLED');
  const code = await new Promise(resolve => { const child = spawn(open, openArguments(bundle), { shell: false, stdio: 'ignore' }); child.on('error', () => resolve(1)); child.on('exit', resolve); });
  if (code !== 0) throw new ToolError('RUNNER_DID_NOT_START');
}

/** @param {string} root @param {{ deadlineMs?: number, pollMs?: number }} [options] */
export async function waitForRunner(root, { deadlineMs = LAUNCH_DEADLINE_MS, pollMs = LAUNCH_POLL_MS } = {}) {
  const listening = () => new Promise(resolve => { const probe = net.createConnection(agentSocketPath(root)); probe.once('connect', () => { probe.destroy(); resolve(true); }); probe.once('error', () => resolve(false)); });
  for (const end = Date.now() + deadlineMs; ; await new Promise(resolve => setTimeout(resolve, pollMs))) {
    if (await listening()) return;
    if (Date.now() >= end) throw new ToolError('RUNNER_DID_NOT_START');
  }
}

/**
 * Builds the caller: when the Runner is closed it opens the app once (concurrent calls share the launch), waits for the socket and repeats the call.
 * @param {{ connect?: typeof connectOnce, launch?: () => Promise<void>, waitReady?: (root: string) => Promise<void> }} [deps]
 */
export function createRunnerCaller({ connect = connectOnce, launch = openApp, waitReady = waitForRunner } = {}) {
  /** @type {Promise<void> | null} */
  let launching = null;
  const ensureOpen = (/** @type {string} */ root) => launching ??= launch().then(() => waitReady(root)).then(() => { caller.opened += 1; }).finally(() => { launching = null; });
  const caller = Object.assign(async (/** @type {string} */ channel, /** @type {object} */ payload, /** @type {string} */ root = dataDir) => {
    try { return await connect(channel, payload, root); }
    catch (error) {
      if (!/** @type {any} */ (error).unreachable) throw error;
      await ensureOpen(root);
      return connect(channel, payload, root);
    }
  }, { opened: 0 });
  return caller;
}

/** Sends one request to the Runner core and resolves with its result; a closed Runner is opened first. */
export const callRunner = createRunnerCaller();

/** MCP tool annotations; every tool is closed-world (only the Runner). @param {string} title @param {boolean} readOnly */
const hints = (title, readOnly, destructive = false, idempotent = readOnly) => ({ title, readOnlyHint: readOnly, destructiveHint: destructive, idempotentHint: idempotent, openWorldHint: false });
const text = (/** @type {unknown} */ value) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }] });
const compact = (/** @type {Record<string, unknown>} */ object) => Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined && value !== null && value !== ''));
const string = (/** @type {string} */ description) => ({ type: 'string', description });
const intent = { project: string('Id do projeto (projects_list).'), environment: string('Id do ambiente do projeto (projects_list).'), platform: { enum: ['web', 'android', 'ios'] }, variant: string('Variante do projeto, quando ele declara variantes (projects_list).'),
  ref: string('Branch, tag ou SHA a rodar. Sem ele, usa a pasta do projeto (Live Reload).'), device: string('Id do aparelho (devices_list).'),
  linkTo: { type: 'array', maxItems: 16, items: { type: 'object', required: ['project'], properties: { project: string('Id do projeto cadastrado (projects_list).'), ref: string('Branch ou tag do projeto. Sem ele, usa a pasta dele.') } },
    description: 'Projetos cadastrados que esta sessão usa, um para cada item de requires. O Runner reaproveita a sessão dele na mesma versão ou inicia o projeto junto.' } };

/** @param {any} args */
function buildIntent(args) {
  return { repositoryId: args.project, stage: args.environment, platform: args.platform, variant: args.variant ?? '',
    ...(args.ref ? { sourceMode: 'ref', ref: args.ref } : { sourceMode: 'local' }),
    ...(args.device ? { device: args.device } : {}), ...(Array.isArray(args.linkTo) && args.linkTo.length ? { links: args.linkTo.map(({ project, ref }) => ref ? { repositoryId: project, sourceMode: 'ref', ref } : { repositoryId: project, sourceMode: 'local' }) } : {}) };
}

/** The place in the code the person wrote when the app serves a source map for the file; otherwise the position in the served file. @param {any} frame */
const frameAt = frame => frame.source ? `${frame.source.file}:${frame.source.line}:${frame.source.column}` : `${frame.url}:${frame.line}:${frame.column}`;
const SOURCE_UNMAPPED = 'Sem source map servido pelo app: as posições são do arquivo servido; procure pelo texto do erro ou pelo nome da função.';
const hasStack = (/** @type {any} */ event) => event.detail?.stack?.length > 0;
const mapped = (/** @type {any} */ event) => event.detail?.stack?.some((/** @type {any} */ frame) => frame.source);
/** One line when stacks came without a mapped origin, so the agent knows to search instead of trusting bundle positions. @param {any[]} events */
const unmappedNote = events => events.some(hasStack) && !events.some(mapped) ? `\n${SOURCE_UNMAPPED}` : '';
// Like DevTools: where the line came from; the whole stack only for errors or when the objects are asked for (the session keeps it whole).
/** @param {any} detail @param {boolean} [whole] */
const originLines = (detail, whole = true) => (detail?.stack?.length ? (whole ? detail.stack : detail.stack.slice(0, 1)).map(frame => `${frame.function || '(anônima)'} (${frameAt(frame)})`) : detail?.url ? [`${detail.url}:${detail.line ?? ''}`] : []).map(item => `\n    em ${item}`).join('');
/** @param {number} bytes */
const sizeText = bytes => bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB` : bytes < 1073741824 ? `${(bytes / 1048576).toFixed(1)} MB` : `${(bytes / 1073741824).toFixed(1)} GB`;
/** A value the page logged, as plain JSON: the collector's tagged nodes become objects, arrays and text for what has no JSON form. @param {any} node @returns {any} */
const plainValue = node => node === null || typeof node !== 'object' ? node : '$' in node ? node.$ : '$a' in node ? node.p.map(plainValue) : Object.fromEntries(node.p.map((/** @type {[string, any]} */ [key, value]) => [key, plainValue(value)]));
/** @param {any} detail */
const requestMark = detail => detail?.host ? ` · ${detail.host}${detail.size ? ` · ${sizeText(detail.size)}` : ''}` : '';
/** With `full`, the objects the page logged come whole under the line. @param {any} event @param {boolean} [full] */
/** A string that holds JSON is the JSON itself. @param {any} value */
const withJsonParsed = value => typeof value === 'string' ? (/^\s*[{[]/.test(value) ? (() => { try { return JSON.parse(value); } catch { return value; } })() : value)
  : Array.isArray(value) ? value.map(withJsonParsed) : value !== null && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withJsonParsed(item)])) : value;
/** One logged object: on the line when it is short, else indented one level per nesting under the line. @param {any} value */
const objectText = value => {
  const shown = withJsonParsed(value);
  if (typeof shown === 'string') return shown;
  const compact = JSON.stringify(shown) ?? String(shown);
  return compact.length <= 100 ? compact : JSON.stringify(shown, null, 2).replace(/\n/g, '\n    ');
};
/** A console line inside groups starts with their titles; the line that opens a group says so. @param {any} detail */
const groupMark = detail => detail?.group ? (detail.group.start ? '[grupo] ' : `[${detail.group.path.join(' › ')}] `) : '';
const logLine = (event, full = false) => `${event.id} ${new Date(event.ts).toISOString().slice(11, 19)} ${event.channel} ${event.severity} ${groupMark(event.detail)}${event.message}${event.channel === 'http' ? requestMark(event.detail) : ''}${originLines(event.detail, full || ['error', 'fatal'].includes(event.severity))}`
  + (full && event.detail?.args?.length ? event.detail.args.map((/** @type {any} */ node, at) => `\n    objeto ${at + 1}: ${objectText(plainValue(node))}`).join('') : '');
/** @param {Record<string, string>} headers */
const headerLines = headers => Object.entries(headers ?? {}).map(([name, value]) => `${name}: ${value}`).join('\n') || '(nenhum)';
/** @param {any} body */
const bodyText = body => body.kind === 'empty' ? '(vazio)' : body.kind === 'unavailable' ? `(conteúdo não disponível: o aparelho informou ${sizeText(body.announced ?? 0)} e não entregou o conteúdo)` : body.kind === 'binary' ? `${body.contentType ?? 'binário'} · ${sizeText(body.size)} · arquivo: ${body.path}` : body.text;
/** @param {any} detail */
const requestText = detail => [`${detail.method} ${detail.url}`, detail.failed ? `Falhou${detail.errorText ? `: ${detail.errorText}` : ''}` : `Status: ${detail.status ?? 'sem resposta'}`,
  detail.durationMs === undefined ? '' : `Duração: ${Math.round(detail.durationMs)} ms`,
  ...(detail.initiator?.length ? ['Chamada por:', ...detail.initiator.map((/** @type {any} */ frame) => `  ${frame.function || '(anônima)'} (${frameAt(frame)})`), ...(detail.initiator.some((/** @type {any} */ frame) => frame.source) ? [] : [`  ${SOURCE_UNMAPPED}`])] : []), detail.bodiesNotStored ? `Corpos não guardados (${detail.bodiesNotStored}).` : '',
  '', 'Cabeçalhos da requisição', headerLines(detail.requestHeaders), '', 'Enviado', bodyText(detail.request),
  '', 'Cabeçalhos da resposta', headerLines(detail.responseHeaders), '', 'Resposta', bodyText(detail.response)].filter((line, index, all) => line !== '' || all[index - 1] !== '').join('\n');
const LOGS_CHARS = 20000, LOG_LINE_CHARS = 1500, LOG_DETAIL_CHARS = 8000;
/**
 * The events within what an agent can read at once: a huge line is cut and a long answer stops, always with the id that brings the rest. One event asked for alone comes whole.
 * @param {any[]} events @param {{ full: boolean, forward: boolean }} options `forward` reads on from a mark, so what is left out is the newest; otherwise the oldest
 */
function logsText(events, { full, forward }) {
  if (!events.length) return 'Sem eventos.';
  const alone = events.length === 1, each = full ? LOG_DETAIL_CHARS : LOG_LINE_CHARS;
  const lines = events.map(event => { const line = logLine(event, full); return alone || line.length <= each ? line : `${line.slice(0, each)}… (+${line.length - each} caracteres; inteiro com until: "${event.id}", limit: 1${full ? '' : ', detail: true'})`; });
  let used = 0;
  const fits = (/** @type {string} */ line) => alone || (used += line.length + 1) <= LOGS_CHARS;
  const cut = (forward ? lines : [...lines].reverse()).findIndex(line => !fits(line));
  const kept = cut < 0 ? lines.length : cut;
  const shown = forward ? events.slice(0, kept) : events.slice(events.length - kept);
  const text = (forward ? lines.slice(0, kept) : lines.slice(lines.length - kept)).join('\n');
  const left = events.length - kept;
  return `${left && !forward ? `(${left} mais antigos ficaram fora para a resposta caber; leia-os com until: "${events[left - 1].id}")\n` : ''}${text}${unmappedNote(shown)}\nÚltimo id: ${shown[shown.length - 1].id}${left && forward ? ` (faltam ${left}: continue com since)` : ''}`;
}
/** Where each term is, with each project's folder said once. @param {{ results: any[], projects: any[], unread?: string[] }} found */
const codeText = ({ results, projects, unread }) => [
  ...projects.map(place => `${place.project} = ${place.root}${place.sha ? ` (commit ${place.sha.slice(0, 7)}, pode ser diferente da pasta)` : ''}`),
  ...results.flatMap(({ term, places, more }) => ['', `"${term}"${places.length ? '' : ': não achei. Tente um trecho menor, a rota ou o endereço da chamada.'}`,
    ...places.map((/** @type {any} */ place) => `- ${place.project} ${place.file}:${place.line} · ${place.partial ? 'parecido, ' : ''}${place.why}${place.code ? ` · código em ${place.code}` : ''}\n  ${place.text}`),
    ...(more ? [`  e mais ${more} ${more === 1 ? 'arquivo' : 'arquivos'}`] : [])]),
  ...(unread?.length ? ['', `Não consegui ler: ${unread.join(', ')}.`] : []),
].join('\n').trim();
/** Whether the app is open, from what the Runner follows on each platform: the browser check, or the app on the device. @param {any} session @param {string | undefined} url */
function appText(session, url) {
  const at = url ? `; endereço ${url}` : '';
  const problem = appView(session);
  if (!LIVE_STATES.has(session.state)) return 'a sessão não está mais em execução';
  if (problem) return `${problem.message}${problem.action ? ` Para resolver: ${problem.action}.` : ''}`;
  if (session.state === 'APP_READY') return `pronto${url ? ` em ${url}` : ''}`;
  if (session.appReady === 'FAILED') return `${notOpenedText(session)}${at}`;
  if (session.appStatus === 'OPEN') return `aberto em ${session.device ?? 'aparelho'}${at}`;
  if (session.readiness === 'ARTIFACT_READY') return 'gerado, sem abrir em um aparelho';
  return url ? `ainda abrindo em ${url}` : 'ainda abrindo';
}
/** @param {any} session @param {any} summary */
function summaryText(session, summary, code) {
  const url = session.serverUrl ?? (session.port ? `http://localhost:${session.port}` : undefined);
  const { phase, navigations } = summary;
  return [`Sessão ${session.id}: ${session.state}${session.reason ? ` (${session.reason}${session.reasonDetail ? `: ${session.reasonDetail}` : ''})` : ''}`, ...code, phase ? `Etapa: ${phase.message}` : '',
    session.liveReload ? `Live Reload: ${session.liveReload.state}${session.liveReload.code ? ` (${errorMessages[session.liveReload.code] ?? session.liveReload.code})` : ''}` : '',
    `App: ${appText(session, url)}`,
    session.sourcePath ? `Pasta do projeto: ${session.sourcePath}` : '', `Eventos no período: ${summary.total}${summary.from ? ` (de ${summary.from.slice(11, 19)} a ${summary.to.slice(11, 19)})` : ''}`, `Por origem: ${JSON.stringify(summary.byChannel)}`, `Por nível: ${JSON.stringify(summary.bySeverity)}`,
    navigations.count ? `O app carregou página ${navigations.count} ${navigations.count === 1 ? 'vez' : 'vezes'} no período (recarga incluída). Última: ${logLine(navigations.last)}` : 'O app não carregou página nova no período.',
    '', 'Últimos erros do console:', ...(summary.consoleErrors.length ? [...summary.consoleErrors.map((/** @type {any} */ event) => logLine(event)), unmappedNote(summary.consoleErrors).trim()].filter(Boolean) : ['(nenhum)']),
    '', 'Requisições com erro (status 400 ou mais, ou que falharam):', ...(summary.failedRequests.length ? summary.failedRequests.map((/** @type {any} */ event) => logLine(event)) : ['(nenhuma)']),
    ...(summary.lastId ? ['', `Último id: ${summary.lastId} (use em since para ler só o que vier depois)`] : [])].filter((line, index, all) => line !== '' || all[index - 1] !== '').join('\n');
}

/** Which code each part of the running app comes from: the app itself, each linked project and what the app still takes from the published address. A folder with changes of its own says how many. @param {any} session @param {any[]} sessions @param {(channel: string, payload: object) => Promise<any>} call */
async function codeLines(session, sessions, call) {
  const live = isLive(session), local = session.sourceMode !== 'ref';
  const changesOf = async (/** @type {string} */ id) => { const count = (await call('git.branches', { repositoryId: id }).catch(() => null))?.changes; return count ? ` · ${count} ${count === 1 ? 'arquivo alterado' : 'arquivos alterados'} na pasta` : ''; };
  const links = linksView(session, sessions) ?? [];
  const [own, options, ...linked] = await Promise.all([live && local ? changesOf(session.repositoryId) : '', live ? call('session.options', { repositoryId: session.repositoryId, ...(local ? { sourceMode: 'local' } : { sourceMode: 'ref', ref: session.ref }) }).catch(() => null) : null,
    ...links.map(async (/** @type {any} */ link) => `Ligado ${link.project}: ${link.source}${link.code ? ` · ${link.code}` : ''}${live && link.session && sessions.find(item => item.id === link.session)?.sourceMode !== 'ref' ? await changesOf(link.project) : ''}${link.reason ? ` (${link.reason})` : ''}`)]);
  const code = codeView(session).code, asked = options?.contract?.requires?.length ?? 0;
  return [code ? `Código: ${code}${own}` : '', ...linked, asked > links.length ? `${asked - links.length} de ${asked} projetos que o app usa vêm do endereço publicado, não do código desta máquina.` : ''].filter(Boolean);
}

const installView = (/** @type {any} */ operation) => compact({ id: operation.id, state: operation.state, device: operation.device?.name, platform: operation.platform, source: operation.source, error: operation.error,
  message: [errorMessages[operation.error ?? operation.warning ?? ''], operation.cleanupFailed && errorMessages.INSTALL_CLEANUP_FAILED].filter(Boolean).join(' ') || undefined, warning: operation.warning, cleanupFailed: operation.cleanupFailed, appId: operation.installed?.appId, log: operation.log?.slice(-8).map((/** @type {any} */ entry) => entry.message), at: operation.updatedAt });
/** @param {{ state: string, code?: string, action?: string } | undefined} live */
const liveReloadView = live => live && compact({ state: live.state, reason: live.code, message: errorMessages[live.code ?? ''], action: live.action });
/** What is wrong with the app on the device, with the op that fixes it: the same notice the window shows. @param {any} session */
const appView = session => {
  const [, code] = (['RUNNING', 'APP_READY'].includes(session.state) && session.appStatus !== 'OPEN' && APP_STATUS_NOTICES[session.appStatus]) || [];
  return code && compact({ status: session.appStatus, message: errorMessages[code], action: APP_STATUS_OPS[session.appStatus] && `device_app ${APP_STATUS_OPS[session.appStatus]}` });
};
/** The code a session runs, in the one format every screen uses; the same for `sessions_list` and `session_summary`. @param {any} session */
const codeView = session => ({ version: session.appVersion ? `v${session.appVersion}` : undefined, code: sessionCode(session) || undefined });
/** Each linked project of a session: its own code (with branch and commit, from the session that serves it) or the published address. @param {any} session @param {any[]} sessions */
const linksView = (session, sessions) => session.links?.map((/** @type {any} */ link) => compact({ project: link.repositoryId, source: link.source === 'published' ? 'publicado' : 'código local', session: link.source === 'published' ? undefined : link.sessionId,
  code: link.source === 'published' ? undefined : sessionCode(sessions.find(item => item.id === link.sessionId) ?? {}) || undefined, reason: link.fallbackReason }));
/** @param {any} session @param {any[]} [sessions] */
const sessionView = (session, sessions = []) => compact({ id: session.id, project: session.repositoryId, environment: session.stage, platform: session.platform, variant: session.variant, state: session.state, kind: kindLabel(session),
  reason: session.reason, branch: session.commit?.branch, ...codeView(session), commit: session.commitSha, url: session.serverUrl ?? (session.port ? `http://localhost:${session.port}` : undefined), port: session.port, remoteUrl: session.remoteUrl,
  folder: session.sourcePath, device: session.device, deviceId: session.deviceId, artifact: session.artifact, links: linksView(session, sessions), liveReload: liveReloadView(session.liveReload), app: appView(session), startedAt: session.createdAt });

const opLine = (/** @type {string} */ op, /** @type {any} */ info) => info.via ? `${op}: ${info.via}${info.degraded ? ` (limitado: ${info.reason})` : ''}` : `${op}: indisponível (${info.reason})`;
/** @param {any} report */
const capabilitiesText = report => [`Plataforma ${report.platform} · estado ${report.state}${report.mode ? ` · modo ${report.mode}${report.modeReason ? ` (agente do iPhone indisponível: ${report.modeReason})` : ''}` : ''}`,
  ...(report.battery ? [`Bateria: ${report.battery.level}%${report.battery.charging ? ', carregando' : ''}.${report.battery.warning ? ` ${report.battery.warning}` : ''}`] : []), ...(report.code ? [`Controle: ${errorMessages[report.code] ?? report.code}${report.reason ? ` Motivo: ${report.reason}.` : ''}${report.action ? ' Chame device_capabilities com retry para tentar de novo.' : ''}`] : []), ...Object.entries(report.ops).map(([op, info]) => opLine(op, info)),
  ...(report.operations ? ['Mudanças no aparelho (device_app, device_environment):', ...Object.entries(report.operations).map(([op, info]) => opLine(op, info))] : [])].join('\n');
/** @param {any} done */
const operationText = done => `${done.resumo}.${done.resultado === undefined ? '' : ` ${JSON.stringify(done.resultado)}`}${done.limite ? ` Limite: ${done.limite}` : ''}`;
const png = (/** @type {string} */ data) => ({ type: 'image', data, mimeType: 'image/png' });

const logFilters = {
  channel: { type: 'array', items: { enum: ['runner', 'build', 'console', 'http', 'android', 'ios', 'activity'] }, description: 'Origens a mostrar (padrão: todas). console é o console do app; http são as requisições; activity é o que o agente e a pessoa fizeram na tela.' },
  severity: { enum: ['trace', 'debug', 'info', 'warn', 'error', 'fatal'], description: 'Nível mínimo (padrão: debug). O que as bibliotecas do sistema dizem dentro do app (WebKit, Security, framework do Android) fica em trace: guardado, e só vem com severity trace.' }, search: string('Texto a procurar na mensagem. "carregou" acha as vezes que o app carregou uma página.'),
  since: string('Horário ISO ou id do último evento já lido. Só os eventos depois dele.'), until: string('Horário ISO ou id de um evento. Só os eventos até ele (inclusive). Com since, delimita um período para comparar dois momentos.'),
  method: { enum: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS', 'OTHER'], description: 'Só requisições com este método (OTHER: os demais).' }, host: string('Só requisições cujo servidor contém este texto (ex.: "api.").'),
  statusMin: { type: 'integer', minimum: 100, maximum: 599, description: 'Só requisições com status a partir deste.' }, statusMax: { type: 'integer', minimum: 100, maximum: 599, description: 'Só requisições com status até este.' },
  failed: { type: 'boolean', description: 'true: só requisições que falharam sem resposta; false: só as que responderam. Os filtros de requisição (method, host, status, failed) deixam de fora tudo que não é requisição.' } };
/** @param {any} args */
const filterPayload = args => compact({ ...(args.channel?.length ? { channels: args.channel } : {}), minSeverity: args.severity ?? 'debug', search: args.search, since: args.since, until: args.until,
  method: args.method, host: args.host, statusMin: args.statusMin, statusMax: args.statusMax, failed: args.failed });

const CONFIRM = 'Código que a pessoa aprovou na janela do Runner: a primeira chamada devolve CONFIRMATION_REQUIRED e o pedido aparece na janela; depois do sim dela, repita com confirm igual ao código.';
const UPDATE_POLL_MS = 2000;
const cleanupItems = process.platform === 'darwin' ? [...CLEANUP_ITEMS, OLD_ITEM] : [...CLEANUP_ITEMS.filter(item => item.id !== 'iphone'), OLD_ITEM];
const itemsField = { type: 'array', items: { enum: cleanupItems.map(item => item.id) }, description: `O que limpar: ${cleanupItems.map(item => `${item.id} (${item.name})`).join('; ')}. Sem itens, vale tudo no estimate e é preciso escolher no cache_prune.` };
const chosenItems = (/** @type {string[] | undefined} */ ids) => ids?.length ? cleanupItems.filter(item => ids.includes(item.id)) : cleanupItems;
const itemsToClear = (/** @type {string[] | undefined} */ ids) => { if (!ids?.length) throw new ToolError('ARGUMENT_INVALID'); return chosenItems(ids); };
const groupsOf = (/** @type {typeof cleanupItems} */ items) => [...new Set(items.flatMap(item => item.groups))];
/** @param {typeof cleanupItems} items @param {any} result */
function estimateText(items, result) {
  const sum = (/** @type {typeof cleanupItems[number]} */ item, /** @type {string} */ field) => item.groups.reduce((total, group) => total + (result.groups?.[group]?.[field] ?? 0), 0);
  const lines = items.filter(item => sum(item, 'bytes') > 0).map(item => `- ${item.name}: ${sizeText(sum(item, 'bytes'))}${sum(item, 'freed') ? `, libera ${sizeText(sum(item, 'freed'))}` : ', em uso agora'}. ${item.effect}`);
  return [lines.length ? 'O que o Runner ocupa:' : 'O Runner não ocupa nada que dê para liberar.', ...lines, result.blockedBy?.length ? `Sessões em andamento seguram parte disso: ${result.blockedBy.length}.` : '', result.installing ? 'Há uma instalação em andamento.' : ''].filter(Boolean).join('\n');
}
const findTool = (/** @type {string} */ name) => tools.find(entry => entry.name === name);
const sleep = (/** @type {number} */ ms) => new Promise(resolve => setTimeout(resolve, ms));

/** What a session tool reads from: the sessions that run, and failing those the ones that ended (their logs, evidence and files stay). */
const LIVE_THEN_ENDED = [isLive, isEnded];

/** @type {{ name: string, annotations: object, description: string, inputSchema: any, choices?: Record<string, { id: string, name?: string }[]>, sessionPools?: ((session: any) => boolean)[], fillsEnvironment?: boolean, sessionOptional?: boolean, deviceFits?: (device: any) => boolean, requiredWhen?: (args: any) => string[], run: (args: any, call: (channel: string, payload: object) => Promise<any>, version: string, connection?: Connection) => Promise<any> }[]} */
const definitions = [
  { name: 'runner_ask', annotations: hints('Pedir ao Runner', false, true, false), description: 'Entrada única: diga o pedido da pessoa nas palavras dela, em português ou inglês, e o Runner escolhe a ferramenta certa e executa ("quanto espaço o runner ocupa", "limpa o espaço dos apps antigos", "para a sessão da loja", "mostra os erros de rede", "toca em Entrar", "deixa sem internet", "roda a loja no android com pagamentos ligado", "atualiza o runner", "cadastra o projeto da pasta ~/x", "a porta 4200 está ocupada, libera"). Diz o que entendeu. Se faltar algo ou houver mais de uma possibilidade, responde com a pergunta e as opções reais (sessões, projetos, aparelhos, categorias de limpeza), sem erro: responda chamando runner_ask de novo só com a resposta. O que apaga dados ou muda a máquina só acontece depois do sim da pessoa na janela do Runner: repita o mesmo pedido com confirm igual ao código recebido.',
    inputSchema: { type: 'object', properties: { say: string('O pedido, como a pessoa disse, ou a resposta à pergunta anterior.'), confirm: string(CONFIRM) }, required: ['say'], additionalProperties: false },
    async run(args, call, version, connection) { return askRunner(args, call, { invoke: (name, given) => callTool(findTool(name), given, call, version, connection), toolOf: findTool, connection }); } },
  { name: 'session_run', annotations: hints('Rodar app', false), description: 'Roda um app cadastrado do começo ao fim com as palavras da pessoa (say, ou os campos): acha o projeto e os ligados pelo nome, escolhe ambiente e aparelho, instala o que falta, planeja, inicia e espera o app ficar pronto. Diz o que escolheu e por quê. Para e diz o que fazer quando algo é da pessoa (valores, aprovação na janela do Runner, aparelho a conectar ou desbloquear) ou quando há mais de uma opção. Sem ref, roda a pasta do projeto com Live Reload. Se ainda estiver subindo, chame de novo com session para continuar esperando.',
    inputSchema: { type: 'object', properties: { say: string('O pedido nas palavras da pessoa, como ela disse: "loja com pagamentos ligado, live reload", "abre no iphone físico", "sobe a loja com pagamentos ligado na branch feature/x". O que faltar volta como pergunta com as opções; os campos abaixo valem por cima.'), project: string('Id, nome ou pasta do projeto, inteiro ou em parte (sem diferenciar maiúsculas, acentos e separadores). Sem ele, vem do say.'), platform: { enum: ['web', 'android', 'ios'], description: 'Sem ele, vem do say.' },
      environment: string('Id ou nome do ambiente. Sem ele, o único ou o de desenvolvimento.'), ref: string('Branch, tag ou SHA. Sem ele, a pasta do projeto (Live Reload).'),
      device: string('Id do aparelho, parte do nome, ou "físico", "emulador", "simulador". Sem ele, o Runner escolhe.'),
      linkTo: { type: 'array', maxItems: 16, items: { type: 'object', required: ['project'], properties: { project: string('Id ou parte do nome do projeto ligado.'), ref: string('Branch ou tag do projeto ligado. Sem ele, a pasta dele.') }, additionalProperties: false }, description: 'Projetos ligados que esta sessão usa.' },
      variant: string('Id ou nome da variante, quando o projeto declara mais de uma (ex.: o app de qual marca).'), session: string('Id de uma sessão que esta ferramenta iniciou, para continuar esperando.'),
      waitSeconds: { type: 'integer', minimum: 0, maximum: 240, description: 'Quanto esperar o app ficar pronto (padrão 120, máximo 240; 0 não espera).' } }, additionalProperties: false },
    async run(args, call) {
      let ask;
      const answer = await runSession(args, call, { buildIntent, onAsk: found => { ask = found; } });
      return { ...text(answer), ...(ask ? { ask } : {}) };
    } },
  { name: 'runner_status', annotations: hints('Estado do Runner', true), description: 'Diz se o Mobile Runner está aberto e quantos projetos e sessões ativas ele tem.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    async run(_args, call, version) {
      const before = /** @type {any} */ (call).opened ?? 0;
      const [projects, sessions] = await Promise.all([call('catalog.list', {}), call('session.list', {})]);
      // The Runner opens itself when closed: say so, so "open" never hides that it was closed a moment ago.
      return text(compact({ open: true, openedNow: (/** @type {any} */ (call).opened ?? 0) > before || undefined, version, projects: projects.length, activeSessions: sessions.filter((/** @type {any} */ session) => LIVE_STATES.has(session.state)).length }));
    } },
  { name: 'projects_list', annotations: hints('Projetos cadastrados', true), description: 'Lista os projetos cadastrados com os ambientes e plataformas que o .mobile-runner.json da pasta de cada um oferece; noConfiguration diz que a pasta ainda não tem o arquivo.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    async run(_args, call) {
      const projects = await call('catalog.list', {});
      // What runs comes from the project folder's .mobile-runner.json, the same source session_run uses, never the registration snapshot.
      const offers = await Promise.all(projects.map((/** @type {any} */ project) => project.problem ? null : call('session.options', { repositoryId: project.id, sourceMode: 'local' })));
      return text(projects.map((/** @type {any} */ project, /** @type {number} */ index) => {
        const options = offers[index];
        if (!options) return compact({ id: project.id, name: project.manifest?.displayName, problem: project.problem });
        return compact({ id: project.id, name: project.manifest?.displayName,
          environments: Object.entries(options.stages ?? {}).map(([id, stage]) => compact({ id, name: options.contract?.names.environments[id], description: /** @type {any} */ (stage).description })),
          variants: options.variants?.length ? options.variants : undefined,
          platforms: runnablePlatforms(options),
          noConfiguration: options.noConfiguration, unreadable: options.unreadable });
      }));
    } },
  { name: 'project_options', annotations: hints('Opções do projeto', true), description: 'O que dá para escolher em um projeto antes de planejar: branches e tags (com a atual e se há alterações na pasta), ambientes, plataformas e variantes da versão escolhida, o que ele exige (requires) e quais projetos ligados podem atendê-lo, com as sessões deles já rodando (versão, porta, quem usa) para reaproveitar, subir ao lado ou parar. Sem ref, vale a pasta do projeto. Com find (início do SHA), devolve o commit.',
    inputSchema: { type: 'object', properties: { project: string('Id do projeto (projects_list).'), ref: string('Branch, tag ou SHA da versão a consultar. Sem ele, a pasta do projeto.'), find: string('Início do SHA (7 a 64 hex) de um commit a localizar.') }, required: ['project'], additionalProperties: false },
    async run(args, call) {
      if (args.find) return text(await call('git.branches', { repositoryId: args.project, find: args.find }));
      const selection = { repositoryId: args.project, ...(args.ref ? { sourceMode: 'ref', ref: args.ref } : { sourceMode: 'local' }) };
      const [refs, options, linkable] = await Promise.all([call('git.branches', { repositoryId: args.project }), call('session.options', selection), call('session.linkable', selection)]);
      if (!options) return text(`O projeto ${args.project} não tem configuração que o Runner consiga ler para rodar${args.ref ? ` nesta versão (${args.ref})` : ''}. Confira o .mobile-runner.json do projeto.`);
      const named = (/** @type {Record<string, string> | undefined} */ names, /** @type {string} */ id) => names?.[id];
      return text(compact({ current: refs.current, changes: refs.changes, branches: refs.branches.slice(0, 100).map((/** @type {any} */ branch) => compact({ name: branch.name, subject: branch.subject, unpushed: branch.unpushed || undefined })),
        tags: refs.tags.slice(0, 50).map((/** @type {any} */ tag) => tag.name),
        environments: Object.entries(options.stages ?? {}).map(([id, stage]) => compact({ id, name: named(options.contract?.names.environments, id), description: /** @type {any} */ (stage).description })),
        platforms: Object.entries(options.platforms ?? {}).filter(([, config]) => config != null).map(([name]) => name),
        variants: options.contract?.names.variants && Object.keys(options.contract.names.variants).length ? options.contract.names.variants : options.variants?.length ? options.variants : undefined,
        availability: options.contract?.availability, requires: options.contract?.requires?.length ? options.contract.requires : undefined, provides: options.contract?.provides ?? undefined,
        linkable: linkable.length ? linkable : undefined, noConfiguration: options.noConfiguration, unreadable: options.unreadable }));
    } },
  { name: 'prerequisites_check', annotations: hints('Conferir ferramentas', true), description: 'Confere as ferramentas da máquina (Git, Java, Android SDK e emulador, Xcode, CocoaPods, simulador do iPhone, disco, rede) e devolve só o que falta ou pede atenção, com a causa e a ação. install diz o id para prerequisite_install quando o Runner instala sozinho. O Node de cada projeto aparece em session_plan.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    async run(_args, call) {
      const { prerequisites } = await call('doctor.run', {});
      const pending = prerequisites.filter((/** @type {any} */ item) => item.status !== 'ok');
      return text({ ready: pending.every((/** @type {any} */ item) => item.status === 'warn'), pending: pending.map((/** @type {any} */ item) => compact({ id: item.id, status: item.status, message: item.message, what: item.what, action: item.action, install: item.prerequisite?.installId, link: item.prerequisite?.url })) });
    } },
  { name: 'prerequisite_install', annotations: hints('Instalar ferramenta', false, false, true), description: 'Instala ou conserta uma ferramenta que o Runner sabe instalar: node (com version, a do session_plan), jdk, android-sdk, android-emulator (cria o aparelho virtual), cocoapods, ios-simulator-runtime, git. Espera terminar (até 4 minutos): se ainda estiver instalando, devolve started e a mesma chamada continua esperando. android-sdk e android-emulator precisam de Java e de os termos do Android SDK serem aceitos pela pessoa (https://developer.android.com/studio/terms, da Google): a primeira chamada devolve CONFIRMATION_REQUIRED com um código e o Runner pergunta à pessoa na janela; só depois do sim dela, repita a chamada com confirm igual ao código. No Mac o Git abre o instalador da Apple: a pessoa conclui nele. Depois confira com prerequisites_check ou session_plan.',
    inputSchema: { type: 'object', properties: { id: { enum: ['node', 'jdk', 'android-sdk', 'android-cmdline-tools', 'android-emulator', 'cocoapods', 'ios-simulator-runtime', 'git'] }, version: string('Versão: do Node (ex.: 20.11.1) ou do Java (21).'),
      confirm: string('Código que a pessoa aprovou na janela para aceitar os termos do Android SDK (android-sdk e android-emulator).'), cancel: { type: 'boolean', description: 'true cancela a instalação em andamento.' } }, required: ['id'], additionalProperties: false },
    async run(args, call) {
      const done = await call('doctor.install', { id: args.id, ...(args.version ? { version: args.version } : {}), ...(args.confirm ? { confirm: args.confirm } : {}), ...(args.cancel ? { action: 'cancel' } : { wait: true }) });
      if (done.status === 'failed') throw new ToolError(done.code ?? 'TOOLCHAIN_INSTALL_FAILED');
      const said = { installed: 'Instalado.', started: 'Ainda instalando. Chame de novo com os mesmos argumentos para continuar esperando.', waiting: 'Conclua no instalador do sistema que o Runner abriu; depois confira com prerequisites_check.', cancelled: 'Instalação cancelada.',
        cancelling: 'Cancelando a instalação.', 'not-running': 'Nada estava sendo instalado.' };
      return text(`${args.id}: ${/** @type {Record<string, string>} */ (said)[done.status] ?? done.status}`);
    } },
  { name: 'devices_list', annotations: hints('Aparelhos', true), description: 'Lista os aparelhos de uma plataforma: conectados (ATTACHED), emuladores e simuladores que dá para ligar (BOOTABLE, use devices_boot) e emulador sem imagem instalada (IMAGE_MISSING). Cada aparelho traz view: available, ou o motivo de a tela não aparecer sem sessão (device_view). Um celular que o adb vê mas não pode usar aparece como UNAUTHORIZED (a pessoa autoriza a depuração USB no aparelho) ou OFFLINE (sem conexão). Aparelho físico só é usado quando o id dele é escolhido. O id vai em device de session_plan e session_start.',
    inputSchema: { type: 'object', properties: { platform: { enum: ['android', 'ios'] }, models: { type: 'boolean', description: 'true: em vez dos aparelhos, lista os modelos (com o tamanho de tela quando a ferramenta informa) e os sistemas que devices_create aceita; need diz a ferramenta a instalar (prerequisite_install) quando não há sistema instalado.' } }, required: ['platform'], additionalProperties: false },
    async run(args, call) { return text(await call(args.models ? 'devices.models' : 'devices.list', { platform: args.platform })); } },
  { name: 'device_view', annotations: hints('Ver a tela do aparelho', true), description: 'Uma captura da tela do aparelho (PNG) sem abrir sessão: emulador ou aparelho Android conectado e Simulador do iPhone ligado. Onde não dá (iPhone físico, aparelho desligado, sem conexão), devolve VIEW_UNAVAILABLE com o motivo, o mesmo que devices_list traz no campo view de cada aparelho. Com sessão, use device_observe com screenshot.',
    inputSchema: { type: 'object', properties: { platform: { enum: ['android', 'ios'] }, device: string('Id do aparelho (devices_list).') }, required: ['platform', 'device'], additionalProperties: false },
    async run(args, call) {
      const { dataUrl } = await call('device.view', { platform: args.platform, device: args.device, action: 'screenshot' });
      return { content: [{ type: 'image', data: String(dataUrl).replace(/^data:image\/png;base64,/, ''), mimeType: 'image/png' }] };
    } },
  { name: 'phone_mirror', annotations: hints('Espelhar celulares', false, false, false), description: 'A página Espelhamento do Runner: mostra celulares de verdade (Android e iPhone, por cabo ou Wi-Fi) lado a lado, sem projeto nem sessão. list diz os celulares achados e o que falta em cada um; show coloca um na tela (sem device, os que estiverem prontos, até o limite) e, em opening, diz os que ainda estão abrindo, sem imagem; hide tira; capture salva uma imagem só com todos; record_start e record_stop gravam um vídeo só com todos e devolvem o arquivo. Só mostra e grava: para tocar no app, use uma sessão.',
    inputSchema: { type: 'object', properties: { action: { enum: ['list', 'show', 'hide', 'capture', 'record_start', 'record_stop'], description: 'O que fazer. Sem ela, list.' }, device: string('Id ou nome do celular, para show e hide.') }, additionalProperties: false },
    async run(args, call) {
      const action = args.action ?? 'list';
      if (action === 'list') return text(await call('mirror.phones', {}));
      return text(await call('mirror.control', { action, ...(args.device ? { device: args.device } : {}) }));
    } },
  { name: 'devices_boot', deviceFits: (/** @type {any} */ device) => device.state === 'BOOTABLE', annotations: hints('Ligar aparelho virtual', false, false, true), description: 'Liga um emulador Android (id avd:Nome) ou um simulador do iPhone (id de devices_list com state BOOTABLE) e espera ele ficar pronto, sem abrir sessão. Útil para deixar o aparelho pronto antes de session_start; session_start também liga o aparelho escolhido. Devolve o id do aparelho ligado. O aparelho ligado aqui fica ligado até a pessoa desligá-lo: uma sessão só desliga o que ela mesma ligou. Sem aparelho virtual, use prerequisite_install android-emulator.',
    inputSchema: { type: 'object', properties: { platform: { enum: ['android', 'ios'] }, device: string('Id do aparelho (devices_list).') }, required: ['platform', 'device'], additionalProperties: false },
    async run(args, call) { return text(await call('devices.boot', { platform: args.platform, device: args.device })); } },
  { name: 'devices_create', annotations: hints('Criar aparelho virtual', false, false, false), description: 'Cria um emulador Android ou um Simulador do iPhone com o modelo e o sistema que a pessoa escolheu (ids de devices_list com models: true) e devolve o id e o nome dele. O aparelho criado aparece em devices_list como qualquer outro, com created: true, e já serve em session_run e devices_boot. O Android usa só sistemas já instalados; sem nenhum, devices_list com models: true devolve need com a ferramenta a instalar.',
    inputSchema: { type: 'object', properties: { platform: { enum: ['android', 'ios'] }, model: string('Id do modelo (devices_list com models: true).'), system: string('Id do sistema (devices_list com models: true; no iPhone, só os que o modelo aceita em systems).') }, required: ['platform', 'model', 'system'], additionalProperties: false },
    async run(args, call) { return text(await call('devices.create', { platform: args.platform, model: args.model, system: args.system })); } },
  { name: 'devices_delete', annotations: hints('Apagar aparelho virtual', false, true, true), description: 'Apaga um aparelho virtual que o Runner criou (created: true em devices_list), só com ele desligado. Nenhum outro aparelho é apagado.',
    inputSchema: { type: 'object', properties: { platform: { enum: ['android', 'ios'] }, device: string('Id do aparelho (devices_list).') }, required: ['platform', 'device'], additionalProperties: false },
    async run(args, call) { return text(await call('devices.delete', { platform: args.platform, device: args.device })); } },
  { name: 'device_open_outside', annotations: hints('Abrir o aparelho fora do Runner', false, false, true), description: 'Abre o aparelho virtual da sessão numa janela própria, fora do Runner; a imagem no Runner continua. O Simulador do iPhone abre como está. O emulador Android não tem como mostrar a janela de uma instância já ligada: ele reinicia com janela e o app é instalado de novo, e isso só acontece com restart: true (sem ele a resposta é DEVICE_RESTART_REQUIRED); um emulador que já tem janela responde alreadyOpen e nada reinicia. Aparelho físico não abre.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), restart: { type: 'boolean', description: 'true: aceita reiniciar o emulador com janela (só o Android precisa).' } }, required: ['session'], additionalProperties: false },
    async run(args, call) { return text(await call('device.openOutside', { sessionId: args.session, ...(args.restart ? { restart: true } : {}) })); } },
  { name: 'device_close_outside', annotations: hints('Fechar a janela do aparelho', false, false, true), description: 'Traz o aparelho virtual de volta para dentro do Runner: fecha a janela dele. O Simulador do iPhone fecha o app Simulator com todas as janelas dele, inclusive as de outros simuladores abertos: esses aparelhos continuam ligados e só perdem a janela, e o aparelho desta sessão segue com a sessão, o espelhamento e os logs. O emulador Android reinicia sem janela e o app abre de novo, e isso só acontece com restart: true (sem ele a resposta é DEVICE_CLOSE_RESTART_REQUIRED); um emulador que já não tem janela responde alreadyClosed e nada reinicia. Aparelho físico não tem janela para fechar. device_capabilities mostra em window se o aparelho está fora do Runner agora (no Simulador, se há alguma janela do Simulador aberta; o Mac não diz de qual aparelho é a janela).',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), restart: { type: 'boolean', description: 'true: aceita reiniciar o emulador sem janela (só o Android precisa).' } }, required: ['session'], additionalProperties: false },
    async run(args, call) { return text(await call('device.closeOutside', { sessionId: args.session, ...(args.restart ? { restart: true } : {}) })); } },
  { name: 'device_restart', annotations: hints('Ligar o aparelho de novo', false, false, true), description: 'Liga de novo o aparelho virtual da sessão (emulador Android ou Simulador do iPhone) depois que ele desligou, por exemplo quando a pessoa fechou a janela do emulador pelo X (o aparelho some e a sessão avisa Aparelho desconectado): ele liga sem janela e o app abre de novo, com a imagem, os logs e o Live Reload de volta. Com o aparelho ainda ligado responde running e nada reinicia. Aparelho físico não liga por aqui.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.') }, required: ['session'], additionalProperties: false },
    async run(args, call) { return text(await call('device.restartDevice', { sessionId: args.session })); } },
  { name: 'device_start_over', annotations: hints('Começar do zero', false, true, true), description: 'Começa o app da sessão do zero no aparelho (Android, Simulador e iPhone igual): o app sai do aparelho com os dados dele, o app desta sessão é instalado de novo e abre. Apaga dados: a primeira chamada devolve CONFIRMATION_REQUIRED e o pedido aparece na janela do Runner; depois do sim da pessoa, repita com confirm igual ao código. Um app de loja ou de versão final ainda pergunta de novo antes de sair. Não vale para web.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), confirm: string('Código que a pessoa aprovou na janela para apagar o app e os dados dele.') }, required: ['session'], additionalProperties: false },
    async run(args, call) { return text(await call('device.startOver', { sessionId: args.session, ...(args.confirm ? { confirm: args.confirm } : {}) })); } },
  { name: 'session_plan', annotations: hints('Planejar sessão', true), description: 'Verifica o que falta para rodar o projeto e devolve o planDigest exigido por session_start. Mostra só as pendências, cada uma com a ação possível: action.kind install-tool pede prerequisite_install (installId e version); stop-session pede session_stop da outra sessão. pipeline traz os passos e o comando de início que a sessão executa. Depois de resolver, chame de novo.',
    inputSchema: { type: 'object', properties: intent, required: ['project', 'environment', 'platform'], additionalProperties: false },
    async run(args, call) {
      const report = await call('session.plan', buildIntent(args));
      return text(compact({ status: report.status, planDigest: report.planDigest,
        pending: report.items.filter((/** @type {any} */ item) => item.status !== 'ok').map((/** @type {any} */ item) => compact({ id: item.id, status: item.status, code: item.code, message: item.message, what: item.what, action: item.action })),
        pipeline: report.pipeline ?? undefined }));
    } },
  { name: 'session_start', annotations: hints('Iniciar sessão', false, false, false), description: 'Inicia a sessão que session_plan liberou: leve project, environment e platform iguais aos do plano e o planDigest que ele devolveu. Para rodar de uma vez, do pedido da pessoa até o app pronto, prefira session_run.',
    inputSchema: { type: 'object', properties: { ...intent, planDigest: string('planDigest devolvido por session_plan.') }, required: ['project', 'environment', 'platform', 'planDigest'], additionalProperties: false },
    async run(args, call) { return text(await call('session.start', { intent: buildIntent(args), planDigest: args.planDigest })); } },
  { name: 'sessions_list', annotations: hints('Sessões', true), description: 'Lista as sessões em execução (all: true traz também as que terminaram) com estado e dados de conexão (url, remoteUrl, device, deviceId, platform) e a pasta do projeto (folder) para usar Playwright ou Appium. links diz, por projeto ligado, se o app usa o código local ou o publicado, com branch e commit.',
    inputSchema: { type: 'object', properties: { all: { type: 'boolean', description: 'Inclui as sessões que terminaram.' } }, additionalProperties: false },
    async run(args, call) {
      const sessions = /** @type {any[]} */ (await call('session.list', {}));
      const shown = args.all ? sessions : sessions.filter(isLive);
      const ended = sessions.length - shown.length;
      const listed = text(shown.map(session => sessionView(session, sessions)));
      return ended ? { ...listed, content: [...listed.content, { type: 'text', text: `${ended} ${ended === 1 ? 'sessão terminou' : 'sessões terminaram'} e não ${ended === 1 ? 'está' : 'estão'} na lista: chame com all: true para ver.` }] } : listed;
    } },
  { name: 'app_install', fillsEnvironment: true, deviceFits: (/** @type {any} */ device) => device.state === 'ATTACHED', requiredWhen: (/** @type {any} */ args) => args.file ? ['device'] : [], annotations: hints('Instalar app', false, false, true), description: 'Começa a instalar um app no aparelho sem abrir sessão e devolve na hora o id da instalação: o app fica completo e funciona sem o Runner, sem observador e sem Live Reload. Acompanhe com app_install_status. Duas formas: uma Branch (project, environment, platform android ou ios e ref: o Runner compila e instala) ou um arquivo (file: caminho de um .apk, .ipa ou .app, mais device). Sem device na Branch, o Runner escolhe um e diz qual. Um arquivo só é instalado com o sim da pessoa: a primeira chamada devolve CONFIRMATION_REQUIRED; o Runner pergunta na janela e, depois do sim, repita a chamada com confirm igual ao código. Pedir de novo a mesma instalação para o mesmo aparelho devolve a que já está em andamento; aparelhos diferentes instalam juntos. Antes de instalar, confere plataforma, processador e versão do sistema com o aparelho e diz o motivo exato quando não serve. Use devices_list para escolher o aparelho.',
    inputSchema: { type: 'object', properties: { project: intent.project, environment: intent.environment, platform: { enum: ['android', 'ios'] }, variant: intent.variant, ref: string('Branch, tag ou SHA a instalar (obrigatório com project).'), device: intent.device,
      file: string('Caminho absoluto de um .apk, .ipa ou .app, no lugar de project.'), confirm: string('Código que a pessoa aprovou na janela para instalar o arquivo.') }, additionalProperties: false },
    async run(args, call) {
      if (args.file) {
        if (!args.device) throw Object.assign(new Error(), { code: 'DEVICE_SELECTION_REQUIRED' });
        return text(installView((await call('install.run', { path: args.file, device: args.device, ...(args.confirm ? { confirm: args.confirm } : {}) })).operation));
      }
      if (!args.project || !args.environment || !args.platform || !args.ref) throw Object.assign(new Error(), { code: 'COMMAND_INVALID' });
      return text(installView((await call('install.run', { intent: buildIntent(args) })).operation));
    } },
  { name: 'app_install_status', annotations: hints('Andamento da instalação', false, false, true), description: 'Mostra as instalações de app: com operation, só aquela; sem ela, todas, da mais nova para a mais antiga. state diz a etapa (QUEUED aguardando, PREPARING, BUILDING gerando, INSTALLING, VALIDATING) ou o fim (DONE, FAILED, CANCELLED, UNKNOWN quando o Runner foi fechado no meio). DONE com warning quer dizer instalado, mas o app não ficou aberto. Com cancel true, cancela a instalação indicada se ela ainda não chegou ao aparelho.',
    inputSchema: { type: 'object', properties: { operation: string('Id devolvido por app_install.'), cancel: { type: 'boolean', description: 'Cancela a instalação indicada em operation.' }, remove: { type: 'boolean', description: 'Tira da lista a instalação indicada em operation, que já terminou.' } }, additionalProperties: false },
    async run(args, call) {
      if (args.remove) {
        if (!args.operation) throw Object.assign(new Error(), { code: 'ARGUMENT_INVALID' });
        return text(await call('install.remove', { operationIds: [args.operation] }));
      }
      if (args.cancel) {
        if (!args.operation) throw Object.assign(new Error(), { code: 'ARGUMENT_INVALID' });
        return text(installView((await call('install.cancel', { operationId: args.operation })).operation));
      }
      const { operations } = await call('install.list', args.operation ? { operationId: args.operation } : {});
      return text(operations.map(installView));
    } },
  { name: 'session_stop', annotations: hints('Parar sessão', false, true, true), description: 'Para a sessão em execução e limpa o workspace dela; os logs, as capturas e as gravações ficam. O emulador ou simulador que o Runner ligou para ela é desligado quando nenhuma outra sessão o usa; um aparelho que já estava ligado e um aparelho físico ficam como estavam. Use quando a pessoa pedir para parar ou quando for rodar outra versão no lugar.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), users: { enum: ['publish', 'stop'], description: 'Quando outros apps usam esta sessão: "publish" (padrão) passa cada um ao endereço publicado do projeto e segue; "stop" para esses apps também. A resposta diz quem usava.' } }, required: ['session'], additionalProperties: false },
    async run(args, call) {
      const sessions = await call('session.list', {}).catch(() => []);
      const all = Array.isArray(sessions) ? sessions : [];
      const live = all.find((/** @type {any} */ item) => item.id === args.session);
      const users = (live?.usedBy ?? []).map((/** @type {any} */ user) => all.find((/** @type {any} */ item) => item.id === user.id)).filter((/** @type {any} */ item) => item && isLive(item));
      for (const host of users) {
        if (args.users === 'stop') await call('session.stop', { sessionId: host.id });
        else if (['RUNNING', 'APP_READY'].includes(host.state)) {
          const link = host.links?.find((/** @type {any} */ item) => item.sessionId === args.session);
          if (link) await call('session.relink', { sessionId: host.id, repositoryId: link.repositoryId, source: 'published', reason: 'stopped-by-you' });
        }
      }
      const stopped = await call('session.stop', { sessionId: args.session });
      if (!users.length) return text(stopped);
      const named = users.map((/** @type {any} */ host) => `${host.id} (${host.platform})`).join(', ');
      return text({ ...stopped, usedBy: users.map((/** @type {any} */ host) => host.id), note: args.users === 'stop' ? `Usada por ${named}: eles foram parados também.` : `Usada por ${named}: eles seguem rodando com o endereço publicado.` });
    } },
  { name: 'session_link', sessionPools: [(/** @type {any} */ session) => isLive(session) && session.links?.length > 0], annotations: hints('Trocar ligação', false, false, true), description: 'Troca, numa sessão que já roda, a ligação com um projeto entre o código dele ("local") e o endereço publicado ("published"), na mesma sessão: só o servidor do app reinicia (cerca de 1 min), com o mesmo código, dependências e logs; o app no aparelho não é reinstalado, só reabre. A sessão do projeto ligado continua rodando; pare-a com session_stop se não for mais usar. Entenda pedidos como "usa o publicado do pagamentos" ou "volta para o meu código do carrinho": project é o nome ou parte dele.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão do app que usa o projeto ligado.'), project: string('Id, nome ou pasta do projeto ligado, inteiro ou em parte (sem diferenciar maiúsculas, acentos e separadores).'),
      source: { enum: ['local', 'published'], description: '"local": o app usa o código do projeto ligado (inicia ou reaproveita a sessão dele). "published": o app usa o endereço publicado.' } }, required: ['session', 'project', 'source'], additionalProperties: false },
    async run(args, call) { return text(await linkSource(args, call)); } },
  { name: 'session_verify', sessionPools: [isUncertain], annotations: hints('Conferir processos', false, false, true), description: 'Confere agora se os processos de uma sessão que não confirmou a parada já terminaram (estado STOP_FAILED ou falha com motivo de processo incerto). Se terminaram, a sessão passa a parada e pode ser excluída; senão devolve uncertain true e nada é encerrado. Para encerrar de novo, use session_stop.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.') }, required: ['session'], additionalProperties: false },
    async run(args, call) { return text(await call('session.verify', { sessionId: args.session })); } },
  { name: 'session_rerun', sessionPools: [isEnded], annotations: hints('Rodar de novo', false, false, false), description: 'Roda de novo uma sessão que terminou, com as mesmas escolhas e uma verificação nova. Devolve a nova sessão ou, se algo bloqueia, o que bloqueia. Se já houver uma sessão igual em andamento (mesmo código, ambiente, plataforma e aparelho), devolve ela com existing: true e uma nota, em vez de abrir outra.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão que terminou.') }, required: ['session'], additionalProperties: false },
    async run(args, call) {
      const result = await call('session.rerun', { sessionId: args.session });
      return text(result?.started?.existing ? { ...result, note: 'Já havia uma sessão igual em andamento: devolvi ela em vez de abrir outra.' } : result);
    } },
  { name: 'session_artifact', sessionPools: LIVE_THEN_ENDED, annotations: hints('App compilado', true), description: 'O app que a sessão compilou e instalou: caminho do arquivo (.apk, .app), tipo, id do app, tamanho e sha256. Use o caminho em device_app install para pôr a mesma versão em outro aparelho.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.') }, required: ['session'], additionalProperties: false },
    async run(args, call) {
      const [sessions, { file }] = await Promise.all([call('session.list', {}), call('artifact.reveal', { sessionId: args.session })]);
      return text({ file, ...sessions.find((/** @type {any} */ item) => item.id === args.session)?.artifact });
    } },
  { name: 'session_logs', sessionPools: LIVE_THEN_ENDED, annotations: hints('Logs da sessão', true), description: 'Eventos de log da sessão, um por linha: "id hora origem nível mensagem". Requisições aparecem como "GET 200 /caminho?query · 120 ms · servidor · tamanho"; use session_request com o id para ver cabeçalhos e corpos. Passe since com o último id para ler só o que veio depois; since e until delimitam um período. Erros trazem a pilha com o arquivo:linha do código do app quando o servidor dele serve o source map. Com detail, os objetos do console vêm inteiros sob a linha. Veja se o app recarregou com search "carregou" na origem runner.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), say: string('O pedido nas palavras da pessoa: "o que deu erro", "as chamadas que falharam", "os avisos", "o log nativo"; os filtros abaixo, se vierem, valem por cima.'), ...logFilters,
      detail: { type: 'boolean', description: 'Inclui, sob cada linha do console, os objetos completos que o app registrou e a pilha inteira (erros já trazem a pilha; as outras linhas trazem só a origem).' },
      limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Quantidade de eventos (padrão 50). Com since, os mais antigos depois dele; sem, os mais recentes.' } }, required: ['session'], additionalProperties: false },
    async run(args, call) {
      const heard = args.say === undefined ? { filters: {} } : interpretLogs(args.say);
      if ('options' in heard) return text(optionsText(args.say, heard.options));
      const events = await call('logs.query', { sessionId: args.session, ...filterPayload({ ...heard.filters, ...compact(args) }), limit: Math.min(args.limit ?? 50, 200) });
      return text(logsText(events, { full: args.detail === true, forward: args.since !== undefined }));
    } },
  { name: 'session_request', sessionPools: LIVE_THEN_ENDED, annotations: hints('Requisição HTTP', true), description: 'Uma requisição HTTP da sessão (navegador, Android ou iPhone), completa: método, endereço com parâmetros, status, duração, cabeçalhos de envio e de resposta e os corpos inteiros. Corpo binário vem só com tipo, tamanho e caminho do arquivo. Traz também quem fez a chamada (a pilha do iniciador, no código do app quando há source map). O id vem de session_logs.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), id: string('Id do evento http em session_logs.') }, required: ['session', 'id'], additionalProperties: false },
    async run(args, call) {
      const detail = await call('session.request', { sessionId: args.session, id: args.id });
      if (!detail) throw new ToolError('REQUEST_NOT_FOUND');
      return text(requestText(detail));
    } },
  { name: 'inspector_dom', annotations: hints('Elementos e CSS', true), description: 'Lê a página da sessão pelo inspetor: os elementos que casam com um seletor CSS (tag, id, classes, texto, posição e tamanho) e o valor calculado das propriedades CSS pedidas. Em navegador, Android e iPhone (iPhone em Desenvolver e em Testar uma branch, que passam pelo Runner).',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), selector: string('Seletor CSS, ex.: #alvo.'), properties: { type: 'array', items: { type: 'string' }, description: 'Propriedades CSS, ex.: color, font-size (até 40).' }, limit: { type: 'integer', minimum: 1, maximum: 50 }, component: { type: 'boolean', description: 'Diz também o componente que desenha cada elemento (framework e nome; arquivo e linha quando o modo de desenvolvimento do React ou do Vue informa). Só o que o framework expõe; sem isso, o campo não vem.' } }, required: ['session', 'selector'], additionalProperties: false },
    async run(args, call) { return text(await call('inspector.dom', { sessionId: args.session, selector: args.selector, ...compact({ properties: args.properties, limit: args.limit, component: args.component }) })); } },
  { name: 'inspector_storage', annotations: hints('Armazenamento do app', false, false, true), description: 'O que o app guarda (diga em palavras com say: "mostra o localStorage", "o que tem no banco", "os cookies"): localStorage, sessionStorage e cookies da página (kind) e os bancos. No localStorage e no sessionStorage, action get lê o valor inteiro de uma chave (key), set grava (key e value) e remove apaga a chave. Os bancos são somente leitura e sobre uma cópia: indexeddb (na página) e sqlite (arquivos do Android debug, do Simulador ou do iPhone com assinatura de desenvolvedor). Nos bancos, action databases lista, schema traz tabelas e colunas e query lê uma tabela (table) ou um SELECT (sql, só sqlite), em páginas de até 500 linhas.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), kind: { enum: ['local', 'session', 'cookies', 'indexeddb', 'sqlite'] }, say: string('O pedido nas palavras da pessoa (em vez de kind).'), action: { enum: ['databases', 'schema', 'query', 'get', 'set', 'remove'] }, key: string('Chave do localStorage ou sessionStorage.'), value: string('Valor a gravar (set).'), database: string('Nome do banco.'), table: string('Tabela (ou object store).'), sql: string('Uma consulta SELECT.'), limit: { type: 'integer', minimum: 1, maximum: 500 }, offset: { type: 'integer', minimum: 0 } }, required: ['session'], additionalProperties: false },
    async run(args, call) {
      const heard = args.kind === undefined && args.say !== undefined ? interpretStorage(args.say) : { kind: args.kind, action: undefined };
      if ('options' in heard) return text(optionsText(args.say ?? 'sem kind', heard.options));
      const ask = (/** @type {string} */ kind) => call('inspector.storage', { sessionId: args.session, kind, ...(args.value !== undefined ? { value: args.value } : {}), ...compact({ action: args.action ?? heard.action, key: args.key, database: args.database, table: args.table, sql: args.sql, limit: args.limit, offset: args.offset }) });
      const found = await ask(heard.kind);
      // "o que tem no banco" in a browser session means the page's IndexedDB: a session without SQLite files answers with that instead of an empty list.
      if (args.say !== undefined && heard.kind === 'sqlite' && found.databases?.length === 0) return text({ sqlite: found, indexeddb: await ask('indexeddb').catch(() => ({ databases: [] })) });
      return text(found); } },
  { name: 'inspector_sources', annotations: hints('Fontes: depurador', false, false, false), description: 'O depurador da página, o mesmo da aba Fontes: lista os scripts, lê o código de um arquivo, põe e tira breakpoint por arquivo e linha, pausa, continua, anda passo a passo (step_over, step_into, step_out) e roda uma expressão na página (evaluate). Pausa e passos devolvem a pilha. Em palavras: say "põe um breakpoint na linha 40 do app.js", "continua", "roda isso no app: document.title". No iPhone lido pelo agente do Live Reload não há depurador e a resposta diz isso.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), say: string('O pedido nas palavras da pessoa (em vez de action).'), action: { enum: ['scripts', 'source', 'breakpoint_set', 'breakpoint_remove', 'pause', 'resume', 'step_over', 'step_into', 'step_out', 'evaluate'] },
      url: string('Arquivo (nome ou trecho do endereço).'), scriptId: string('Id de um script de scripts.'), line: { type: 'integer', minimum: 1 }, condition: string('Condição do breakpoint.'), breakpointId: string('Id devolvido ao pôr um breakpoint.'), expression: string('Expressão a rodar na página.') }, required: ['session'], additionalProperties: false },
    async run(args, call) {
      const heard = args.action === undefined && args.say !== undefined ? interpretSources(args.say) : { request: { action: args.action } };
      if ('options' in heard) return text(optionsText(args.say ?? 'sem action', heard.options));
      if (heard.request.action === undefined) throw new ToolError('ARGUMENT_INVALID');
      return text(await call('inspector.sources', { sessionId: args.session, ...heard.request, ...compact({ url: args.url, scriptId: args.scriptId, line: args.line, condition: args.condition, breakpointId: args.breakpointId, expression: args.expression }) }));
    } },
  { name: 'inspector_performance', annotations: hints('Desempenho e memória', true), description: 'Como a página está agora: memória (heap usado e total), nós do DOM, listeners, quantas vezes o layout e o estilo foram refeitos e o tempo gasto em scripts e layout, o carregamento, a primeira pintura, os recursos e os quadros por segundo (o que o aparelho não informa vem vazio). Use antes e depois de uma ação para ver se a memória cresce; gc coleta o lixo antes, para a memória ser a que a página realmente guarda.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), gc: { type: 'boolean', description: 'Coletar o lixo antes de medir.' } }, required: ['session'], additionalProperties: false },
    async run(args, call) { return text(await call('inspector.performance', { sessionId: args.session, ...compact({ gc: args.gc }) })); } },
  { name: 'inspector_store', annotations: hints('Store do app', true), description: 'Ações e estados do store do app (NgRx ou Redux, pelo protocolo do Redux DevTools): sem state, lista as ações a partir de since; com state (número da ação), devolve o estado depois dela e, com previous, o que mudou.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), since: { type: 'integer', minimum: 0 }, state: { type: 'integer', minimum: 0 }, previous: { type: 'integer', minimum: 0 } }, required: ['session'], additionalProperties: false },
    async run(args, call) { return text(await call('inspector.store', { sessionId: args.session, ...compact({ since: args.since, state: args.state, previous: args.previous }) })); } },
  { name: 'session_summary', sessionPools: LIVE_THEN_ENDED, annotations: hints('Resumo da sessão', true), description: 'Resumo para decidir o próximo passo: estado e etapa da sessão, se o app está pronto (endereço), contagem de eventos por origem e nível, quantas vezes o app carregou uma página (recarga incluída) e a última, últimos erros do console e requisições com erro (com id para session_request). Aceita os mesmos filtros de session_logs; com since e until, compara dois momentos (resumo antes e depois de uma mudança). Termina com o último id, a marca para since.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), ...logFilters }, required: ['session'], additionalProperties: false },
    async run(args, call) {
      const [sessions, summary] = await Promise.all([call('session.list', {}), call('logs.summary', { sessionId: args.session, ...filterPayload(args) })]);
      const session = sessions.find((/** @type {any} */ item) => item.id === args.session);
      if (!session) throw new ToolError('SESSION_NOT_FOUND');
      return text(summaryText(session, summary, await codeLines(session, sessions, call)));
    } },
  { name: 'session_screenshot', sessionPools: LIVE_THEN_ENDED, annotations: hints('Última captura', true), description: 'A última captura de tela que a sessão guardou (PNG); sem nenhuma guardada, mostra a tela agora, sem salvar arquivo nem ligar o controle. Para guardar um print agora, use session_capture.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.') }, required: ['session'], additionalProperties: false },
    async run(args, call) {
      const { dataUrl } = await call('artifact.screenshot', { sessionId: args.session });
      return { content: [{ type: 'image', data: String(dataUrl).replace(/^data:image\/png;base64,/, ''), mimeType: 'image/png' }] };
    } },
  { name: 'device_capabilities', annotations: hints('O que o aparelho permite', false, false, true), description: 'O que o agente pode fazer na sessão (observar, tocar, digitar, rolar...), por operação, e o que é limitado ou indisponível, com o motivo. Web, Android, Simulador e iPhone têm controle; no iPhone o modo diz se é o agente (wda) ou o iPhone Mirroring (mirroring). O estado do controle é preparing, ready, failed (não ficou pronto em 60 s), blocked (permissão, confiança, cabo ou rede), notfound ou busy; com retry o controle recomeça e o aparelho é verificado de novo.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), retry: { type: 'boolean', description: 'true: recomeça o controle do aparelho (tentar de novo / verificar de novo).' } }, required: ['session'], additionalProperties: false },
    async run(args, call) { return text(capabilitiesText(await call('device.capabilities', { sessionId: args.session, window: true, ...(args.retry ? { retry: true } : {}) }))); } },
  { name: 'device_observe', annotations: hints('Ler a tela', true), description: 'Lê a tela da sessão como uma árvore de elementos, uma linha por elemento: [e12] button "Entrar" x,y largura×altura native|web. Use a referência (e12) em device_act. No Android, a página da WebView aparece dentro do elemento webview. Atravessa shadow DOM e iframes da mesma origem. A árvore vem enxuta (até 300 elementos, listas longas resumidas, posição só do que se toca); o cabeçalho diz o que ficou de fora, e com maxNodes os itens de lista vêm todos.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), scope: { enum: ['viewport', 'all'], description: 'viewport (padrão) só o que está visível; all inclui o que está fora da tela.' },
      root: elementRef, query: { type: 'object', properties: { text: string('Texto contido no nome ou valor.'), role: string('Papel exato, ex.: button, textbox, link.') }, additionalProperties: false, description: 'Devolve só os elementos que combinam, sem hierarquia.' },
      source: { type: 'array', items: { enum: ['native', 'web', 'ocr'] }, description: 'Origens a incluir (padrão: todas).' }, format: { enum: ['text', 'json'] },
      maxNodes: { type: 'integer', minimum: 1, maximum: 1000, description: 'Padrão 300.' }, screenshot: { type: 'boolean', description: 'Anexa a captura da tela.' } }, required: ['session'], additionalProperties: false },
    async run(args, call) {
      const { session, ...options } = args;
      const seen = await call('device.observe', { sessionId: session, ...options });
      return { content: [{ type: 'text', text: args.format === 'json' ? JSON.stringify({ obs: seen.obs, screen: seen.screen, header: seen.header, omitted: seen.omitted, missing: seen.missing, nodes: seen.nodes }) : seen.text }, ...(seen.screenshot ? [png(seen.screenshot)] : [])] };
    } },
  { name: 'device_act', annotations: hints('Agir na tela', false, false, false), description: 'Age na tela da sessão, por elemento (ref de device_observe) ou por ponto (at). tap, long_press, type (texto no elemento em foco ou no ref), clear, scroll (direction é o que você quer VER: down mostra o que está abaixo), swipe (direction é o movimento do dedo, oposto ao scroll), drag (de ref/at até to), press (enter, delete, tab, escape, back, forward, reload; home e apps só no aparelho), navigate (url http ou https). scroll com until rola até o texto aparecer, o conteúdo acabar ou maxScrolls. A resposta diz o que entrou e saiu da tela, o título e o diálogo aberto; com expect, também se o esperado apareceu: não releia a tela sem precisar. Para vários passos seguidos, use device_flow.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), ...actionFields, confirm: string('Código de aprovação de uma ação que apaga dados.') }, required: ['session', 'action'], additionalProperties: false },
    async run(args, call) {
      const { session, ...rest } = args;
      const done = await call('device.act', { sessionId: session, ...compact(rest) });
      if (done.ask === 'AMBIGUOUS') return { ...text(`${rest.target ? `"${rest.target}"` : 'Esse elemento'} aparece em mais de um elemento. Qual deles?`), ask: { field: 'ref', options: done.options } };
      if (done.ask === 'NOT_FOUND' && rest.target) return text(`Não achei "${rest.target}" na tela. Leia a tela com device_observe e veja o nome do elemento.`);
      if (done.ask === 'NOT_FOUND') return { ...text(`Esse elemento não está mais na tela. ${done.options.length ? 'Escolha um dos que estão na tela e chame' : 'Não há nada acionável agora. Leia a tela com device_observe e chame'} de novo com ref e obs ${done.obs}.`), ...(done.options.length ? { ask: { field: 'ref', options: done.options } } : {}) };
      return text(actText(done));
    } },
  { name: 'device_flow', annotations: hints('Fazer vários passos', false, false, false), description: 'Faz vários passos na tela numa chamada só, em ordem: cada passo é uma ação de device_act (com target ou ref) ou uma espera (wait, como o for de device_wait). Para no primeiro que não der certo e diz qual, por quê, o tempo de cada passo e como a tela ficou. Use sempre que já souber o caminho (login, menu, formulário): é mais rápido e gasta menos do que um passo por chamada. Ponha expect no passo que troca de tela. Não apaga dados nem muda o aparelho: isso é device_app e device_environment, com o sim da pessoa.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), steps: { type: 'array', minItems: 1, maxItems: 20, description: 'Passos em ordem, ex.: [{"action":"type","target":"E-mail","text":"ana@exemplo.com"},{"action":"tap","target":"Entrar","expect":"Início"}].',
      items: { type: 'object', properties: { ...actionFields, wait: waitFields }, oneOf: [{ required: ['action'] }, { required: ['wait'] }], additionalProperties: false } } }, required: ['session', 'steps'], additionalProperties: false },
    async run(args, call) {
      const done = await call('device.flow', { sessionId: args.session, steps: args.steps.map(compact) });
      return text(flowText(done, code => agentMessages[/** @type {keyof typeof agentMessages} */ (code)] ?? /** @type {Record<string, string>} */ (errorMessages)[code]));
    } },
  { name: 'device_app', annotations: hints('Ciclo de vida do app', false, true, false), description: 'Ciclo de vida do app na sessão: launch, terminate, relaunch (fecha e abre de novo: recria a tela do app quando a página parou), install (.apk no Android, .app no Simulador do iOS, .ipa ou .app no iPhone), uninstall, clear_data, state, list, open_url. Sem app, vale o app da sessão. uninstall e clear_data apagam dados: a primeira chamada devolve CONFIRMATION_REQUIRED; peça a aprovação da pessoa no Runner e repita com o código em confirm. Veja device_capabilities para o que existe em cada aparelho.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), op: { enum: Object.keys(DEVICE_OPS.app) }, app: DEVICE_OPS.app.launch.props.app, path: DEVICE_OPS.app.install.props.path, url: DEVICE_OPS.app.open_url.props.url,
      confirm: string('Código de aprovação de uma ação que apaga dados.') }, required: ['session', 'op'], additionalProperties: false },
    async run(args, call) {
      const { session, op, confirm, ...params } = args;
      return text(operationText(await call('device.operate', { sessionId: session, kind: 'app', op, params: compact(params), ...(confirm ? { confirm } : {}) })));
    } },
  { name: 'device_environment', annotations: hints('Mudar estado do aparelho', false, true, false), description: 'Muda o estado do aparelho ou do navegador. Em palavras da pessoa, use say ("deixa sem internet", "fonte grande", "abre o link https://…", "limpa os dados do app"): se o pedido for ambíguo, a resposta lista o que dá para pedir. Ou, com precisão, kind e op: location (set, clear), permissions (grant, revoke, reset), network (offline, wifi, data, throttle, reset), environment (font_scale, display, display_reset, viewport, viewport_reset: só na web; viewport troca o tamanho, a densidade, o toque e o user agent da página por um aparelho do catálogo, ex.: preset iphone-17, sem recarregar), system (notification, biometric). Cada kind+op tem os próprios params. Nem tudo existe em todo aparelho (emulador, aparelho real, web): device_capabilities lista o que vale e o motivo do que não. permissions.reset apaga permissões e pede confirm.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), kind: { enum: ENVIRONMENT_KINDS }, op: { type: 'string' }, params: { type: 'object' }, say: string('O pedido nas palavras da pessoa, em português ou inglês (em vez de kind e op).'), confirm: string('Código de aprovação de uma ação que apaga dados.') },
      required: ['session'], additionalProperties: false,
      oneOf: [{ required: ['say'] }, ...ENVIRONMENT_KINDS.flatMap(kind => Object.keys(/** @type {any} */ (DEVICE_OPS)[kind]).map(op => ({ required: ['kind', 'op'], properties: { kind: { const: kind }, op: { const: op }, params: paramsSchema(kind, op) } })))] },
    async run(args, call) {
      const { session, kind, op, params, confirm, say } = args;
      if (say !== undefined && kind === undefined) {
        const heard = interpretEnvironment(say);
        if ('options' in heard) return text(optionsText(heard.said, heard.options));
        if (heard.steps.length === 1) return text(operationText(await call('device.operate', { sessionId: session, kind: heard.steps[0].kind, op: heard.steps[0].op, params: heard.steps[0].params ?? {}, ...(confirm ? { confirm } : {}) })));
        // Several things at once: each runs, and the answer says which were applied and which failed and why.
        const applied = [], failed = [];
        for (const step of heard.steps) {
          try { applied.push(operationText(await call('device.operate', { sessionId: session, kind: step.kind, op: step.op, params: step.params ?? {}, ...(confirm ? { confirm } : {}) }))); }
          catch (error) { failed.push(`${step.kind}.${step.op}: ${/** @type {any} */ (error)?.code ?? /** @type {any} */ (error)?.message ?? 'falhou'}`); }
        }
        return text([...(applied.length ? [`Aplicado:\n${applied.join('\n')}`] : []), ...(failed.length ? [`Falhou:\n${failed.join('\n')}`] : [])].join('\n'));
      }
      if (kind === undefined || op === undefined) throw new ToolError('ARGUMENT_INVALID');
      return text(operationText(await call('device.operate', { sessionId: session, kind, op, params: params ?? {}, ...(confirm ? { confirm } : {}) })));
    } },
  { name: 'device_wait', annotations: hints('Esperar a tela', true), description: 'Espera a tela ficar como você precisa: um texto, papel ou nome aparecer (ou sumir com gone), um ref voltar a existir, a página chegar a uma url, ou a tela ficar parada (idle: duas leituras iguais e a página carregada). Com any, várias alternativas ao mesmo tempo. Sem o resultado no tempo, devolve TIMEOUT com o título, o diálogo aberto, o nome mais parecido e a última leitura.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), for: waitFields,
      timeoutMs: { type: 'integer', minimum: 1, maximum: 60000, description: 'Padrão 10000.' }, intervalMs: { type: 'integer', minimum: 100, maximum: 5000, description: 'Padrão 500.' } }, required: ['session', 'for'], additionalProperties: false },
    async run(args, call) {
      const { session, ...rest } = args;
      const done = await call('device.wait', { sessionId: session, ...compact(rest) });
      if (done.ask === 'AMBIGUOUS') return { ...text(`Esse elemento aparece em mais de um elemento. Qual deles?`), ask: { field: 'ref', options: done.options } };
      if (done.ask) return text(`Esse elemento não está mais na tela. Agora há: ${done.options.length ? optionList(done.options) : 'nada acionável'}.`);
      return text(waitText(done));
    } },
  { name: 'session_capture', annotations: hints('Capturar a tela', false, false, false), description: 'Tira um print da tela do aparelho agora, salva na pasta de dados do Runner e devolve a imagem e o caminho.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.') }, required: ['session'], additionalProperties: false },
    async run(args, call) {
      const { file, dataUrl } = await call('session.capture', { sessionId: args.session });
      return { content: [{ type: 'image', data: String(dataUrl).replace(/^data:image\/png;base64,/, ''), mimeType: 'image/png' }, { type: 'text', text: file }] };
    } },
  { name: 'session_record_start', annotations: hints('Começar gravação', false, false, false), description: 'Começa a gravar o vídeo da tela (navegador, Android e Simulator; o iPhone físico grava pela janela do Runner). Uma gravação por sessão. Junto do vídeo sai o passo a passo em .md: cada toque com o minuto, as chamadas, as respostas de erro e o que mudou na tela.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), steps: { type: 'boolean', description: 'false grava só o vídeo, sem o passo a passo.' } }, required: ['session'], additionalProperties: false },
    async run(args, call) { await call('session.record', { sessionId: args.session, action: 'start', steps: args.steps !== false }); return text('Gravando.'); } },
  { name: 'session_record_stop', annotations: hints('Parar gravação', false, false, false), description: 'Para a gravação de vídeo da sessão e devolve o caminho do vídeo (file) e do passo a passo (steps), para anexar os dois ao ticket. Use depois de session_record_start.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.') }, required: ['session'], additionalProperties: false },
    async run(args, call) { return text(await call('session.record', { sessionId: args.session, action: 'stop' })); } },
  { name: 'session_evidence', sessionPools: LIVE_THEN_ENDED, annotations: hints('Montar evidências', false, false, false), description: 'Monta a pasta de evidências da sessão (resumo.md, logs.md, capturas, vídeos e requisicoes/). Para o ticket: resumo.md, capturas e vídeos; logs.md e requisicoes/ têm o tráfego completo do app, com tokens e dados pessoais.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), title: string('Título do resumo.'), notes: string('Notas livres, por exemplo os passos para reproduzir.') }, required: ['session'], additionalProperties: false },
    async run(args, call) { return text(await call('session.evidence', { sessionId: args.session, ...(args.title ? { title: args.title } : {}), ...(args.notes ? { notes: args.notes } : {}) })); } },
  { name: 'cache_estimate', annotations: hints('Quanto o Runner ocupa', true), description: 'Quanto espaço o Runner ocupa no disco, por categoria (dependências, Node, Android, iPhone, registros, cópias do Live Reload e apps antigos), e quanto dá para liberar agora sem atrapalhar sessões em andamento. Use antes de cache_prune.',
    choices: { items: cleanupItems }, inputSchema: { type: 'object', properties: { items: itemsField }, additionalProperties: false },
    async run(args, call) { const items = chosenItems(args.items); return text(estimateText(items, await call('cache.estimate', { groups: groupsOf(items) }))); } },
  { name: 'cache_prune', annotations: hints('Liberar espaço', false, true, true), description: 'Libera espaço do disco apagando o que o Runner baixou ou criou e refaz quando precisar (items: dependências, Node, Android, iPhone, registros, cópias do Live Reload, apps antigos). Sessões em andamento e cópias com alterações da pessoa ficam. Sempre com o sim da pessoa na janela: a primeira chamada devolve CONFIRMATION_REQUIRED; repita com confirm igual ao código. Sem items, pergunta o que limpar; veja os tamanhos com cache_estimate.',
    choices: { items: cleanupItems }, inputSchema: { type: 'object', properties: { items: { ...itemsField, minItems: 1, description: itemsField.description.replace(' Sem itens, vale tudo no estimate e é preciso escolher no cache_prune.', ' É preciso escolher: sem itens, a resposta pergunta quais.') }, confirm: string(CONFIRM) }, required: ['items'], additionalProperties: false },
    async run(args, call) {
      const result = await call('cache.prune', { groups: groupsOf(itemsToClear(args.items)), ...(args.confirm ? { confirm: args.confirm } : {}) });
      return text([`${sizeText(result.bytesFreed)} liberados.`, ...(result.failed ?? []).map((/** @type {any} */ item) => `${item.name} continua ocupando espaço (${item.code}).`), ...(result.kept?.length ? [`Ficaram ${result.kept.length} cópia(s) com alterações ou em uso por uma sessão.`] : [])].join('\n'));
    } },
  { name: 'session_remove', annotations: hints('Excluir sessões paradas', false, true, true), description: 'Exclui da lista sessões que já pararam (STOPPED, FAILED ou NOT_RUN), com logs, capturas e gravações. Nunca exclui sessão em execução: pare antes com session_stop. Diga quais em sessions (id ou nome) ou stopped true para todas as paradas; sem nada, exclui a única parada ou pergunta qual. Com o sim da pessoa na janela: a primeira chamada devolve CONFIRMATION_REQUIRED; repita com confirm igual ao código.',
    inputSchema: { type: 'object', properties: { sessions: { type: 'array', maxItems: 100, items: { type: 'string' }, description: 'Ids ou nomes das sessões paradas a excluir.' }, stopped: { type: 'boolean', description: 'true: todas as sessões paradas.' }, confirm: string(CONFIRM) }, additionalProperties: false },
    async run(args, call) {
      const [sessions, catalog] = await Promise.all([call('session.list', {}), call('catalog.list', {})]);
      const names = new Map(catalog.map((/** @type {any} */ project) => [project.id, project.manifest?.displayName ?? project.id]));
      const pool = sessions.filter(hasEnded).map((/** @type {any} */ session) => ({ id: session.id, name: [names.get(session.repositoryId) ?? session.repositoryId, session.platform, session.variant, session.state].filter(Boolean).join(' '), folder: session.repositoryId }));
      /** @type {{ id: string, name: string }[]} */
      let chosen = [];
      if (args.stopped) chosen = pool;
      else if (args.sessions?.length) {
        for (const term of args.sessions) {
          const found = resolveTerm(term, pool);
          const item = 'item' in found ? found.item : 'none' in found ? bestMatch(term, pool) : null;
          if (item) chosen.push(/** @type {any} */ (item));
          else if ('many' in found) return { ...text(`"${term}" combina com mais de uma sessão parada. Qual delas?`), ask: { field: 'sessions', options: found.many } };
          else return text(`Não achei a sessão parada "${term}". ${pool.length ? `Paradas: ${optionList(pool)}.` : 'Nenhuma sessão parada; a que roda precisa de session_stop antes.'}`);
        }
      } else if (pool.length === 1) chosen = pool;
      else if (pool.length) return { ...text(`Qual sessão parada excluir?`), ask: { field: 'sessions', options: pool } };
      if (!chosen.length) return text('Não há sessão parada para excluir.');
      const done = await call('session.remove', { sessionIds: chosen.map(item => item.id), ...(args.confirm ? { confirm: args.confirm } : {}) });
      return text(`Excluí ${done.removed.length} ${done.removed.length === 1 ? 'sessão' : 'sessões'}.${done.kept?.length ? ` ${done.kept.length} ficou: ainda em uso ou sem confirmar que parou.` : ''}`);
    } },
  { name: 'port_free', annotations: hints('Liberar porta', false, true, true), description: 'Libera uma porta ocupada encerrando o programa que a usa (o nome dele aparece para a pessoa). Se a porta é de uma sessão do Runner, devolve o id dela: pare com session_stop. Porta já livre responde isso. Com o sim da pessoa na janela: a primeira chamada devolve CONFIRMATION_REQUIRED; repita com confirm igual ao código.',
    inputSchema: { type: 'object', properties: { port: { type: 'integer', minimum: 1, maximum: 65535, description: 'Número da porta, ex.: 4200.' }, confirm: string(CONFIRM) }, required: ['port'], additionalProperties: false },
    async run(args, call) {
      const done = await call('process.stopPortOwner', { port: args.port, ...(args.confirm ? { confirm: args.confirm } : {}) });
      return text(done.free ? `A porta ${args.port} já está livre.` : done.session ? `${done.message} Pare a sessão com session_stop session="${done.session}" e a porta se libera.` : `O programa da porta ${args.port} foi encerrado.`);
    } },
  { name: 'project_add', annotations: hints('Cadastrar projeto', false, false, true), description: 'Cadastra no Runner a pasta de um projeto (um repositório Git com um app Angular, Ionic ou Capacitor). A pasta não muda: o Runner só lê. Cadastrar de novo a mesma pasta devolve o projeto que já existe. Depois use project_options e session_run.',
    inputSchema: { type: 'object', properties: { path: string('Caminho da pasta do repositório; ~ vale a pasta da pessoa.'), app: string('Nome do app, quando a pasta tem mais de um.') }, required: ['path'], additionalProperties: false },
    async run(args, call) {
      const added = await call('catalog.add', { path: args.path.replace(/^~(?=\/|$)/, os.homedir()), ...(args.app ? { app: args.app } : {}) });
      const options = await call('session.options', { repositoryId: added.id, sourceMode: 'local' });
      return text(compact({ id: added.id, name: added.manifest?.displayName, platforms: runnablePlatforms(options),
        environments: Object.keys(options?.stages ?? {}), noConfiguration: options?.noConfiguration }));
    } },
  { name: 'project_remove', annotations: hints('Tirar projeto do Runner', false, true, true), description: 'Tira um projeto da lista do Runner. A pasta do projeto não é apagada; sessões em andamento dele impedem. Com o sim da pessoa na janela: a primeira chamada devolve CONFIRMATION_REQUIRED; repita com confirm igual ao código.',
    inputSchema: { type: 'object', properties: { project: string('Id ou nome do projeto (projects_list).'), confirm: string(CONFIRM) }, required: ['project'], additionalProperties: false },
    async run(args, call) {
      const done = await call('catalog.remove', { id: args.project, ...(args.confirm ? { confirm: args.confirm } : {}) });
      return text(done.removed ? `O projeto ${args.project} saiu da lista.` : `O projeto ${args.project} não estava na lista.`);
    } },
  { name: 'code_find', sessionOptional: true, annotations: hints('Achar no código', true), description: 'Acha onde um fluxo está no código, sem ler o repositório: mande de uma vez, em terms, os textos da tela, as rotas, os endereços das chamadas e os erros. Devolve até 3 lugares por termo, com projeto, arquivo, linha, trecho e motivo (define a rota, faz a chamada, texto da tela, usa a tradução). Com session, procura no código que a sessão roda (a pasta ou o commit da branch) e nos projetos ligados a ela; depois nos outros cadastrados. Só lê. Use antes de abrir arquivos e abra só o trecho apontado.',
    inputSchema: { type: 'object', properties: { terms: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 10, description: 'O que procurar, um item por termo: "Meus pedidos", "/pedidos/12", "GET https://api.exemplo.com/pedidos", "Cannot read properties".' },
      session: string('Id da sessão do app, quando há uma.'), project: string('Id ou nome do projeto, quando não há sessão. Sem os dois, procura em todos os cadastrados.') }, required: ['terms'], additionalProperties: false },
    async run(args, call) {
      const done = await call('code.find', compact({ sessionId: args.session, repositoryId: args.session ? undefined : args.project, terms: args.terms }));
      return text(codeText(done));
    } },
  { name: 'contract_read', annotations: hints('Ler a configuração do projeto', true), description: 'Lê o .mobile-runner.json do projeto (o contrato: ambientes, plataformas, passos e variáveis) numa versão (ref) ou na pasta. Devolve o contrato lido, o que a versão oferece, os scripts do package.json, o problema se o arquivo é inválido e um rascunho quando o projeto ainda não tem arquivo. Use antes de contract_save.',
    inputSchema: { type: 'object', properties: { project: string('Id ou nome do projeto (projects_list).'), ref: string('Branch, tag ou SHA. Sem ele, a pasta do projeto.') }, required: ['project'], additionalProperties: false },
    async run(args, call) {
      const view = await call('contract.read', { repositoryId: args.project, ...(args.ref ? { sourceMode: 'ref', ref: args.ref } : { sourceMode: 'local' }) });
      return text(compact({ file: view.file, version: view.version, editable: view.editable, present: view.present, contract: view.contract, invalid: view.invalid?.message, availability: view.availability, scripts: view.scripts, draft: view.draft }));
    } },
  { name: 'contract_save', annotations: hints('Salvar a configuração do projeto', false, true, true), description: 'Grava o .mobile-runner.json na pasta do projeto, validado como a tela valida (contrato fechado: cada propriedade tem papel definido, sem campos livres); só vale na branch em que a pasta está. Leia antes com contract_read e mande o contrato inteiro. Com o sim da pessoa na janela: a primeira chamada devolve CONFIRMATION_REQUIRED; repita igual, com confirm igual ao código.',
    inputSchema: { type: 'object', properties: { project: string('Id ou nome do projeto (projects_list).'), contract: { type: 'object', description: 'O contrato inteiro (o conteúdo do .mobile-runner.json), como contract_read devolve.' }, ref: string('Branch da pasta; sem ele, a pasta do projeto.'), confirm: string(CONFIRM) }, required: ['project', 'contract'], additionalProperties: false },
    async run(args, call) {
      const contract = typeof args.contract === 'string' ? (() => { try { return JSON.parse(args.contract); } catch { throw new ToolError('ARGUMENT_INVALID'); } })() : args.contract;
      const done = await call('contract.save', { repositoryId: args.project, ...(args.ref ? { sourceMode: 'ref', ref: args.ref } : { sourceMode: 'local' }), contract, ...(args.confirm ? { confirm: args.confirm } : {}) });
      return text(`Salvei ${done.file} (branch ${done.branch}).${done.missingScripts?.length ? ` Scripts que o contrato chama e o package.json não tem: ${done.missingScripts.join(', ')}.` : ''}`);
    } },
  { name: 'runner_update', annotations: hints('Atualizar o Runner', false, false, true), description: 'Atualiza o próprio Runner. action check diz se há versão nova; prepare baixa e prepara a versão nova e espera ficar pronta; apply faz tudo (confere, prepara, espera) e troca a versão: só com o sim da pessoa na janela (a primeira chamada devolve CONFIRMATION_REQUIRED; repita com confirm igual ao código) e sem sessão em andamento. O Runner reabre sozinho ao terminar.',
    inputSchema: { type: 'object', properties: { action: { enum: ['check', 'prepare', 'apply'], description: 'check (padrão), prepare ou apply.' }, confirm: string(CONFIRM),
      waitSeconds: { type: 'integer', minimum: 0, maximum: 240, description: 'Quanto esperar a versão ficar pronta (padrão 240).' } }, additionalProperties: false },
    async run(args, call) {
      const action = args.action ?? 'check';
      const found = await call('update.check', {});
      const state = await call('update.status', {});
      if (!found.available && state.step !== 'ready') return text(`O Runner já está na versão ${found.current}, a mais recente.`);
      if (action === 'check') return text(`Versão ${found.latest} disponível (a atual é ${found.current}).${found.notes ? `\n${found.notes}` : ''}`);
      if (state.step !== 'ready') {
        // Already preparing: only wait. Asking again would be a second preparation, and the window would show it as a failure.
        if (['idle', 'failed', 'applied', undefined].includes(state.step)) await call('update.prepare', { version: found.latest });
        const end = Date.now() + Math.min(args.waitSeconds ?? 240, 240) * 1000;
        for (;;) {
          const now = await call('update.status', {});
          if (now.step === 'failed') throw new ToolError(now.code ?? 'UPDATE_PREPARE_FAILED');
          if (now.step === 'ready') break;
          if (Date.now() >= end) return text(`A versão ${found.latest} ainda está sendo preparada (etapa ${now.step}). Chame runner_update de novo para continuar esperando.`);
          await sleep(UPDATE_POLL_MS);
        }
      }
      if (action === 'prepare') return text(`A versão ${found.latest} está pronta. Para trocar, chame runner_update com action apply.`);
      await call('update.apply', { ...(args.confirm ? { confirm: args.confirm } : {}) });
      return text(`Atualizando para a versão ${found.latest}. O Runner reabre quando terminar.`);
    } },
  { name: 'session_share', annotations: hints('Compartilhar sessão na rede', false, false, true), description: 'Abre uma sessão web para outros aparelhos da mesma rede, por um link que expira, ou fecha o compartilhamento (enabled false). Abrir pede o sim da pessoa na janela: a primeira chamada devolve CONFIRMATION_REQUIRED; repita com confirm igual ao código.',
    inputSchema: { type: 'object', properties: { session: string('Id da sessão.'), enabled: { type: 'boolean', description: 'true abre (padrão), false fecha.' }, confirm: string(CONFIRM) }, required: ['session'], additionalProperties: false },
    async run(args, call) {
      const enabled = args.enabled !== false;
      const done = await call('session.share', { sessionId: args.session, enabled, ...(enabled && args.confirm ? { confirm: args.confirm } : {}) });
      return text(enabled ? `Compartilhada em ${done.url}${done.expiresAt ? ` até ${new Date(done.expiresAt).toLocaleTimeString('pt-BR')}` : ''}.` : 'Compartilhamento encerrado.');
    } },
  { name: 'project_variables', annotations: hints('Variáveis do projeto', true), description: 'Quais variáveis o projeto pede num ambiente e plataforma, e quais já estão preenchidas ou faltam. Só os nomes: os valores ficam fora do agente, e quem preenche é a pessoa na aba Variáveis do Runner.',
    inputSchema: { type: 'object', properties: { project: intent.project, environment: intent.environment, platform: { enum: ['web', 'android', 'ios'] }, variant: intent.variant }, required: ['project', 'environment', 'platform'], additionalProperties: false },
    async run(args, call) {
      const { fields } = await call('secrets.status', { repositoryId: args.project, stage: args.environment, platform: args.platform, variant: args.variant ?? '' });
      const lines = fields.map((/** @type {any} */ field) => `- ${field.key}: ${field.present ? 'preenchida' : field.optional ? 'vazia (opcional)' : 'falta'}`);
      return text(fields.length ? lines.join('\n') : 'Este projeto não pede variáveis aqui.');
    } },
];

/** Every tool also reads `say`: the person's words fill the fields the call leaves empty, in the same vocabulary `runner_ask` routes by. */
const sayField = string('O pedido nas palavras da pessoa, em português ou inglês, informal e sem acento ("limpa o espaço dos apps antigos", "toca em Entrar"): o que dá para entender dela preenche os campos que faltam e a resposta diz o que foi entendido; os campos preenchidos valem por cima.');
export const tools = definitions.map(tool => 'say' in tool.inputSchema.properties ? tool : { ...tool, inputSchema: { ...tool.inputSchema, properties: { ...tool.inputSchema.properties, say: sayField } } });

/** @param {unknown} error */
function toolFailure(error) {
  const code = /** @type {any} */ (error)?.code;
  const known = typeof code === 'string' && /^[A-Z][A-Z0-9_]{2,100}$/.test(code) ? code : 'RUNNER_IO_FAILURE';
  if (known === 'AGENT_CONTROL_OFF') return text(agentMessages.AGENT_CONTROL_OFF);
  // Without a known cause the detail and where to look next say more than the catalog's sentence.
  const explained = known === 'RUNNER_IO_FAILURE' ? undefined : agentMessages[/** @type {keyof typeof agentMessages} */ (known)] ?? /** @type {Record<string, string>} */ (errorMessages)[known];
  const detail = String(/** @type {any} */ (error)?.message ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const message = explained ?? `O Runner não conseguiu concluir a operação${detail ? ` (${detail})` : ''}. Confira com runner_status e tente de novo; se repetir, veja a causa em session_summary da sessão.`;
  const reason = typeof /** @type {any} */ (error)?.reason === 'string' ? /** @type {any} */ (error).reason : '';
  const cause = typeof /** @type {any} */ (error)?.cause === 'string' ? /** @type {any} */ (error).cause : '';
  return { isError: true, content: [{ type: 'text', text: `${known}: ${message}${reason ? ` Motivo: ${reason}` : ''}${cause ? ` Causa: ${cause}` : ''}` }] };
}

/** What the agent reads when one choice is missing: a short title and a plain question. @type {Record<string, string>} */
const PICK_TEXT = { project: 'Qual projeto?', environment: 'Em qual ambiente?', platform: 'Em qual plataforma?', device: 'Em qual aparelho?', variant: 'Qual variante do app?', ref: 'Qual branch ou tag?', session: 'Qual sessão?' };
/** @typedef {{ memory?: any }} Connection */

/** The question as plain text: one line, the real options numbered with the exact value to send back, and what the agent does next. @param {{ field: string, options: { id: string, name?: string, folder?: string }[] }} ask @param {string} question */
function questionText(ask, question) {
  const understood = /^(?:Entendi: [^.]+\.)/.exec(question)?.[0];
  const prompt = PICK_TEXT[ask.field];
  const list = optionList(ask.options);
  const first = prompt && /^(Para \S+ falta acertar|Entendi:|Falta )/.test(question) ? [understood, /Falta [^.]+\. ("[^"]+" [^.]+\.)/.exec(question)?.[1], prompt].filter(Boolean).join(' ') : question.split('\n')[0].replace(`: ${list}`, '').replace(/\s+([.?])/g, '$1');
  const named = ask.options.map(option => option.name || option.folder || option.id);
  const lines = ask.options.map((option, at) => `${at + 1}. ${named.filter(name => name === named[at]).length > 1 ? `${named[at]} (${option.id})` : named[at]} - ${ask.field}: ${JSON.stringify(ask.field === 'sessions' ? [option.id] : option.id)}`);
  return `${first}\n${lines.join('\n')}\nPergunte à pessoa com a sua ferramenta de pergunta e chame de novo com o valor da resposta.`;
}

/**
 * One tool call end to end: the words and fields are understood, the tool runs, and a question with real options comes back as plain text.
 * `ask` in the outcome tells a router which field the question is about, so the next answer only completes it.
 * @param {typeof tools[number]} tool @param {any} given @param {(channel: string, payload: object) => Promise<any>} call @param {string} version @param {Connection} connection
 * @returns {Promise<{ result: any, ask?: { field: string, options: { id: string, name?: string }[] }, args?: Record<string, any> }>}
 */
async function callTool(tool, given, call, version, connection) {
  const prepared = await prepare(tool, given, call);
  /** @type {{ result: any, ask?: any, args?: Record<string, any> }} */
  let outcome;
  if ('reply' in prepared) outcome = { result: text(prepared.reply), ask: prepared.ask, args: prepared.args };
  else {
    try {
      const { ask, ...result } = await tool.run(prepared.args, call, version, connection);
      outcome = { result: prepared.notes.length ? { ...result, content: [{ type: 'text', text: prepared.notes.join(' ') }, ...result.content] } : result, ask, args: prepared.args };
    } catch (error) {
      if (!FORM_CODES.has(/** @type {any} */ (error)?.code)) throw error;
      outcome = { result: text(await formQuestion(tool, error, call, given)), args: prepared.args };
    }
  }
  if (!outcome.ask) return outcome;
  return { ...outcome, result: { ...outcome.result, content: [{ type: 'text', text: questionText(outcome.ask, outcome.result.content[0]?.text ?? '') }, ...outcome.result.content.slice(1)] } };
}

/**
 * One JSON-RPC message in, the reply out (null for notifications). `connection` is what lasts across one client's calls: the question a router left open and how to ask the person.
 * @param {any} message @param {(channel: string, payload: object) => Promise<any>} call @param {string} version @param {Connection} [connection]
 */
export async function handleMessage(message, call, version, connection = {}) {
  const id = message?.id;
  const reply = (/** @type {object} */ body) => ({ jsonrpc: '2.0', id, ...body });
  if (id === undefined || id === null) return null;
  if (message.method === 'initialize') {
    // The Claude profile this connection runs in, so the Runner keeps its Copiloto and its MCP link current there too; the Runner may be closed, which is fine.
    void call('agents.profile', { configDir: process.env.CLAUDE_CONFIG_DIR ?? '' }).catch(() => {});
    return reply({ result: { protocolVersion: PROTOCOL_VERSION, capabilities: { tools: { listChanged: true } }, serverInfo: { name: 'mobile-runner', version }, instructions: INSTRUCTIONS } });
  }
  if (message.method === 'ping') return reply({ result: {} });
  if (message.method === 'tools/list') return reply({ result: { tools: tools.map(({ name, annotations, description, inputSchema }) => ({ name, annotations, description, inputSchema })) } });
  if (message.method === 'tools/call') {
    const tool = findTool(message.params?.name);
    if (!tool) return reply({ error: { code: -32602, message: 'Ferramenta desconhecida.' } });
    try { return reply({ result: (await callTool(tool, message.params.arguments ?? {}, call, version, connection)).result }); }
    catch (error) { return reply({ result: FORM_CODES.has(/** @type {any} */ (error)?.code) ? text(await formQuestion(tool, error, call, message.params.arguments)) : toolFailure(error) }); }
  }
  return reply({ error: { code: -32601, message: 'Método não suportado.' } });
}

/** Serves MCP over stdio: one JSON-RPC message per line. */
/** The runtime folder this module was loaded from (`<dataDir>/runtime/<name>/src/mcp.mjs`), or null when it runs from elsewhere. */
function runtimeOf(/** @type {string} */ self, /** @type {string} */ root) {
  const relative = path.relative(path.join(root, 'runtime'), fileURLToPath(self));
  return relative.startsWith('..') || path.isAbsolute(relative) ? null : relative.split(path.sep)[0];
}

/**
 * An agent keeps its MCP process for days while the Runner updates under it: before each message the server looks at the runtime
 * the launcher now serves and, when it changed, takes that version's handler and tells the agent its tools changed.
 */
export async function serveMcp({ input = process.stdin, output = process.stdout, call = callRunner, root = dataDir, self = import.meta.url } = {}) {
  const { version } = JSON.parse(await readFile(new URL('../package.json', self), 'utf8'));
  let loaded = runtimeOf(self, root);
  let active = { handle: handleMessage, call, version };
  const current = async () => {
    if (!loaded) return active;
    const marker = (await readFile(path.join(root, 'bin', 'mcp-runtime'), 'utf8').catch(() => '')).trim();
    if (!marker || marker === loaded) return active;
    try {
      const folder = path.join(root, 'runtime', marker);
      const next = await import(pathToFileURL(path.join(folder, 'src', 'mcp.mjs')).href);
      const fresh = JSON.parse(await readFile(path.join(folder, 'package.json'), 'utf8')).version;
      active = { handle: next.handleMessage, call: call === callRunner ? next.callRunner : call, version: fresh };
      loaded = marker;
      output.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' }) + '\n');
    } catch { /* a runtime still being written stays for the next message */ }
    return active;
  };
  const pending = new Set();
  /** @type {Connection} */
  const connection = {};
  const lines = readline.createInterface({ input });
  lines.on('line', line => {
    if (!line.trim()) return;
    const work = (async () => {
      let message;
      try { message = JSON.parse(line); } catch { output.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON inválido.' } }) + '\n'); return; }
      const { handle, call: caller, version: serving } = await current();
      const response = await handle(message, caller, serving, connection);
      if (response) output.write(JSON.stringify(response) + '\n');
    })().finally(() => pending.delete(work));
    pending.add(work);
  });
  await new Promise(resolve => lines.once('close', resolve));
  await Promise.all(pending);
}
