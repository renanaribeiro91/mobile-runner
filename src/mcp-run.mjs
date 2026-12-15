// @ts-check
import { errorMessages } from './domain/error-messages.mjs';

const MAX_WAIT_SECONDS = 240;
const DEFAULT_WAIT_SECONDS = 120;
const PLAN_ROUNDS = 3;
const DEV_NAMES = /^(dev|desenv|development|desenvolvimento|local)$/;
const PHYSICAL_TERMS = new Set(['fisico', 'physical']);
const VIRTUAL_TERMS = new Set(['emulador', 'emulator', 'simulador', 'simulator']);
const FAILED_STATES = new Set(['FAILED', 'STOPPED', 'STOPPING', 'STOP_FAILED']);

/** The person or the agent must act before the run can go on; `message` says what. */
class Stop extends Error {}

const fold = (/** @type {unknown} */ value) => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const label = (/** @type {{ id: string, name?: string }} */ item) => item.name && item.name !== item.id ? `${item.id} (${item.name})` : item.id;
const options = (/** @type {any[]} */ items) => items.map(label).join('; ');

const words = (/** @type {unknown} */ value) => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const aliases = (/** @type {{ id: string, name?: string, folder?: string }} */ item) => [item.id, item.name, item.folder].filter(Boolean);
const hasWords = (/** @type {string[]} */ haystack, /** @type {string[]} */ needle) => needle.length > 0 && haystack.some((_, start) => needle.every((word, index) => haystack[start + index] === word));

/**
 * Exact id, whole name (id, display name or checkout folder), whole words, then part of a name; a tie or no match stops with the candidates.
 * @param {string} kind @param {string} term @param {{ id: string, name?: string, folder?: string }[]} items
 */
function pick(kind, term, items) {
  const key = fold(term);
  const termWords = words(term);
  const stages = [
    (/** @type {any} */ item) => item.id === term,
    (/** @type {any} */ item) => aliases(item).some(alias => fold(alias) === key),
    (/** @type {any} */ item) => aliases(item).some(alias => hasWords(words(alias), termWords)),
    (/** @type {any} */ item) => aliases(item).some(alias => fold(alias).includes(key)),
  ];
  for (const matches of stages) {
    const found = items.filter(matches);
    if (found.length === 1) return found[0];
    if (found.length > 1) throw new Stop(`${kind} "${term}" combina com mais de um: ${options(found)}. Repita com o id de um deles.`);
  }
  throw new Stop(`${kind} "${term}" não existe.${items.length ? ` Opções: ${options(items)}.` : ''}`);
}

const isPhysical = (/** @type {any} */ device) => typeof device.physical === 'boolean' ? device.physical : device.state === 'ATTACHED' && !/^emulator-/.test(device.id) && !/^[A-F0-9-]{36}$/i.test(device.id);

/** @param {string} platform */
const physicalHelp = platform => platform === 'ios'
  ? 'Nenhum iPhone físico conectado. A pessoa precisa ligar o aparelho por cabo ou Wi-Fi, desbloquear e tocar em Confiar neste computador.'
  : 'Nenhum aparelho Android físico conectado. A pessoa precisa conectar o cabo, desbloquear e autorizar a depuração USB.';

/** @param {string} term @param {string} platform @param {(channel: string, payload: object) => Promise<any>} call @returns {Promise<{ id: string, why?: string }>} */
async function chooseDevice(term, platform, call) {
  /** @type {any[]} */
  const devices = await call('devices.list', { platform });
  const termWords = words(term);
  const exact = devices.find(device => device.id === term);
  if (exact) return { id: exact.id };
  const one = (/** @type {string} */ kind, /** @type {any[]} */ found, /** @type {string} */ why) => {
    if (found.length > 1) throw new Stop(`Mais de um ${kind}: ${options(found)}. Repita com o id de um deles em device.`);
    return { id: found[0].id, why: `${found[0].name ?? found[0].id} — ${why}` };
  };
  if (termWords.some(word => PHYSICAL_TERMS.has(word))) {
    const found = devices.filter(device => device.state === 'ATTACHED' && isPhysical(device));
    if (!found.length) throw new Stop(physicalHelp(platform));
    return one('aparelho físico conectado', found, 'único físico conectado');
  }
  if (termWords.some(word => VIRTUAL_TERMS.has(word))) {
    const running = devices.filter(device => device.state === 'ATTACHED' && !isPhysical(device));
    if (running.length) return one('aparelho virtual ligado', running, 'único virtual ligado');
    const bootable = devices.filter(device => device.state === 'BOOTABLE');
    if (!bootable.length) throw new Stop(platform === 'android' ? 'Não há emulador Android. Use prerequisite_install com id android-emulator.' : 'Não há simulador do iPhone. Use prerequisite_install com id ios-simulator-runtime.');
    const chosen = one('aparelho virtual que dá para ligar', bootable, 'único virtual disponível, ligado agora');
    const booted = await call('devices.boot', { platform, device: chosen.id });
    return { id: booted?.id ?? chosen.id, why: chosen.why };
  }
  return { id: pick('Aparelho', term, devices.filter(device => device.state !== 'IMAGE_MISSING')).id };
}

/** @param {any} item @returns {string} */
function pendingText(item) {
  const action = item.action;
  if (action?.kind === 'stop-session') return `${item.message} Outra sessão usa isso: pare-a com session_stop session="${action.sessionId}" só se ela não for mais necessária, e chame session_run de novo.`;
  if (action?.kind === 'open-variables') return `${item.message} A pessoa precisa informar o valor de ${action.key} na aba Variáveis do Runner (${action.environment}); depois chame session_run de novo.`;
  return item.message ?? item.id;
}

/** Installs what the Runner can install; anything that needs the person or the agent's decision stops the run. @param {any} item @param {(channel: string, payload: object) => Promise<any>} call */
async function install(item, call) {
  const { installId, version } = item.action;
  let done;
  try { done = await call('doctor.install', { id: installId, ...(version ? { version } : {}), wait: true }); }
  catch (error) {
    if (/** @type {any} */ (error)?.code !== 'CONFIRMATION_REQUIRED') throw error;
    throw new Stop(`Instalar ${installId} precisa da aprovação da pessoa na janela do Runner. ${/** @type {any} */ (error).reason ?? ''} Depois use prerequisite_install com id ${installId} e confirm igual ao código.`.trim());
  }
  if (done.status === 'failed') throw new Stop(`Não foi possível instalar ${installId}: ${/** @type {Record<string, string>} */ (errorMessages)[done.code] ?? done.code ?? 'falha na instalação'}`);
  if (done.status === 'waiting') throw new Stop(`${installId}: a pessoa precisa concluir o instalador do sistema que o Runner abriu; depois chame session_run de novo.`);
  if (done.status !== 'installed') throw new Stop(`${installId} ainda está instalando. Chame session_run de novo para continuar.`);
}

/** @param {any} intent @param {(channel: string, payload: object) => Promise<any>} call */
async function planAndStart(intent, call) {
  /** @type {any} */
  let report;
  for (let round = 0; round <= PLAN_ROUNDS; round += 1) {
    report = await call('session.plan', intent);
    // The core says when this is exactly a session already in progress: that one is the answer, not a second one.
    if (report.running) return { id: report.running.id, existing: true };
    if (report.status === 'READY') return call('session.start', { intent, planDigest: report.planDigest });
    if (round === PLAN_ROUNDS) break;
    const pending = report.items.filter((/** @type {any} */ item) => !['ok', 'warn'].includes(item.status));
    const manual = pending.filter((/** @type {any} */ item) => item.action?.kind !== 'install-tool');
    if (manual.length) throw new Stop(`Falta antes de rodar:\n${manual.map((/** @type {any} */ item) => `- ${pendingText(item)}`).join('\n')}`);
    for (const item of pending) await install(item, call);
  }
  throw new Stop(`O plano ainda tem pendências depois de ${PLAN_ROUNDS} tentativas:\n${report.items.filter((/** @type {any} */ item) => !['ok', 'warn'].includes(item.status)).map((/** @type {any} */ item) => `- ${pendingText(item)}`).join('\n')}`);
}

/** @param {any} session */
const sessionUrl = session => session.serverUrl ?? session.remoteUrl ?? (session.port ? `http://localhost:${session.port}` : undefined);
const READY = new Set(['HTTP_READY', 'REMOTE_HTTP_READY', 'APP_LAUNCHED']);
const isReady = (/** @type {any} */ session) => session.state === 'APP_READY' || (session.state === 'RUNNING' && READY.has(session.readiness));
const isBuiltOnly = (/** @type {any} */ session) => session.state === 'RUNNING' && session.readiness === 'ARTIFACT_READY';

/**
 * Waits for the session to be ready, failed or out of time; returns the line that tells the agent what happened and what to use next.
 * @param {string} id @param {number} seconds @param {number} pollMs @param {(channel: string, payload: object) => Promise<any>} call
 */
async function waitFor(id, seconds, pollMs, call) {
  const end = Date.now() + seconds * 1000;
  /** @type {any} */
  let session;
  for (;;) {
    session = (await call('session.list', {})).find((/** @type {any} */ item) => item.id === id);
    if (!session) return `Sessão ${id} não encontrada. Veja sessions_list.`;
    if (isReady(session) || isBuiltOnly(session) || FAILED_STATES.has(session.state) || Date.now() >= end) break;
    await new Promise(resolve => setTimeout(resolve, pollMs));
  }
  const url = sessionUrl(session);
  if (isReady(session)) return `Sessão ${id}: pronta${url ? ` em ${url}` : ''}. Use device_observe para ver a tela e session_summary para o estado e os erros.`;
  if (isBuiltOnly(session)) return `Sessão ${id}: app compilado, mas não foi instalado nem aberto num aparelho. Veja session_artifact para o arquivo e devices_list para os aparelhos.`;
  if (FAILED_STATES.has(session.state)) {
    const reason = session.reason ? ` ${/** @type {Record<string, string>} */ (errorMessages)[session.reason] ?? session.reason}` : '';
    return `Sessão ${id}: ${session.state}.${reason} Veja a causa em session_summary session="${id}".`;
  }
  return `Sessão ${id}: ainda subindo (${session.state}). Chame session_run com session="${id}" para continuar esperando.`;
}

/**
 * Switches one linked project of a running session between the provider's own code and the published address (same session, only its server restarts).
 * @param {any} args @param {(channel: string, payload: object) => Promise<any>} call
 * @returns {Promise<string>}
 */
export async function linkSource(args, call) {
  try {
    if (!args.session || !args.project || !['local', 'published'].includes(args.source)) throw new Stop('Informe session, project (o projeto ligado) e source ("local" para o código dele, "published" para o endereço publicado).');
    /** @type {any[]} */
    const [sessions, catalog] = await Promise.all([call('session.list', {}), call('catalog.list', {})]);
    const session = sessions.find(item => item.id === args.session);
    if (!session) throw new Stop(`A sessão ${args.session} não existe.`);
    const linked = (session.links ?? []).map((/** @type {any} */ link) => {
      const project = catalog.find((/** @type {any} */ item) => item.id === link.repositoryId);
      return { id: link.repositoryId, name: project?.manifest?.displayName, folder: project?.checkoutPath?.split('/').pop() };
    });
    if (!linked.length) throw new Stop('Esta sessão não usa nenhum projeto ligado.');
    const project = pick('Projeto ligado', args.project, linked);
    const result = await call('session.relink', { sessionId: args.session, repositoryId: project.id, source: args.source });
    const now = result?.links?.find((/** @type {any} */ link) => link.repositoryId === project.id)?.source ?? args.source;
    return now === 'published'
      ? `${label(project)}: o app agora usa o endereço publicado. Só o servidor do app reiniciou. A sessão de ${label(project)} continua rodando; use session_stop nela se não for mais usar.`
      : `${label(project)}: o app agora usa o seu código. Só o servidor do app reiniciou.`;
  } catch (error) {
    if (error instanceof Stop) return error.message;
    throw error;
  }
}

/**
 * Resolves a request in the person's words into one running session.
 * @param {any} args @param {(channel: string, payload: object) => Promise<any>} call
 * @param {{ buildIntent: (args: any) => object, pollMs?: number }} deps
 * @returns {Promise<string>}
 */
export async function runSession(args, call, { buildIntent, pollMs = 2000 }) {
  const seconds = Math.max(0, Math.min(args.waitSeconds ?? DEFAULT_WAIT_SECONDS, MAX_WAIT_SECONDS));
  try {
    if (args.session) return await waitFor(args.session, seconds, pollMs, call);
    if (!args.project || !args.platform) throw new Stop('Informe project e platform (ou session para continuar esperando uma sessão).');
    /** @type {any[]} */
    const catalog = await call('catalog.list', {});
    const projects = catalog.map(project => ({ id: project.id, name: project.manifest?.displayName, folder: project.checkoutPath?.split('/').pop() }));
    const project = pick('Projeto', args.project, projects);
    const chosen = [`projeto ${label(project)}`];
    const selection = { repositoryId: project.id, ...(args.ref ? { sourceMode: 'ref', ref: args.ref } : { sourceMode: 'local' }) };
    const projectOptions = await call('session.options', selection);
    if (!projectOptions) throw new Stop(`O projeto ${label(project)} não tem configuração para rodar. Use project_options para ver o motivo.`);

    const platforms = Object.entries(projectOptions.platforms ?? {}).filter(([, config]) => config != null).map(([name]) => name);
    if (!platforms.includes(args.platform)) throw new Stop(`O projeto ${label(project)} não tem a plataforma ${args.platform}. Plataformas: ${platforms.join(', ') || 'nenhuma'}.`);

    const names = projectOptions.contract?.names?.environments ?? {};
    const environments = Object.keys(projectOptions.stages ?? {}).map(id => ({ id, name: names[id] }));
    let environment;
    if (args.environment) environment = pick('Ambiente', args.environment, environments);
    else {
      const development = environments.filter(item => DEV_NAMES.test(fold(item.id)) || DEV_NAMES.test(fold(item.name)));
      environment = environments.length === 1 ? environments[0] : development.length === 1 ? development[0] : null;
      if (!environment) throw new Stop(`Ambiente do projeto ${label(project)}: ${environments.length ? `escolha um entre ${options(environments)}` : 'nenhum configurado'}. Repita com environment.`);
      chosen.push(`ambiente ${label(environment)} — ${environments.length === 1 ? 'único' : 'o de desenvolvimento'}`);
    }

    const variantNames = projectOptions.contract?.names?.variants ?? {};
    const variants = [...new Set([...Object.keys(variantNames), ...(projectOptions.variants ?? [])])].map(id => ({ id, name: variantNames[id] }));
    let variant;
    if (args.variant) variant = pick('Variante', args.variant, variants);
    else if (variants.length === 1) { variant = variants[0]; chosen.push(`variante ${label(variant)} — única`); }
    else if (variants.length > 1) throw new Stop(`O projeto ${label(project)} tem variantes: ${options(variants)}. Repita com variant (o nome que a pessoa usou basta).`);

    /** @type {{ project: string, ref?: string }[]} */
    const linkTo = [];
    for (const link of args.linkTo ?? []) {
      const linked = pick('Projeto ligado', link.project, projects);
      linkTo.push({ project: linked.id, ...(link.ref ? { ref: link.ref } : {}) });
      chosen.push(`ligado a ${label(linked)}`);
    }

    let device;
    if (args.device && args.platform !== 'web') {
      device = await chooseDevice(args.device, args.platform, call);
      if (device.why) chosen.push(`aparelho ${device.why}`);
    }

    const intent = buildIntent({ project: project.id, environment: environment.id, platform: args.platform, variant: variant?.id, ref: args.ref, device: device?.id, linkTo });
    const started = await planAndStart(intent, call);
    if (started.existing) chosen.push('já havia uma sessão igual em andamento: usei ela em vez de abrir outra');
    const head = `Escolhas: ${chosen.join('; ')}.`;
    return `${head}\n${await waitFor(started.id, seconds, pollMs, call)}`;
  } catch (error) {
    if (error instanceof Stop) return error.message;
    throw error;
  }
}
