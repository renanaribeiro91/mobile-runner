// @ts-check
import { errorMessages } from '../../shared/domain/error-messages.mjs';
import { startLine } from '../../contexts/projects/domain/version-label.mjs';
import { bestMatch, fold, label, optionList, resolveTerm, words } from '../../shared/domain/resolution.mjs';
import { interpretRun, variantsIn } from '../../shared/domain/run-words.mjs';
import { TERMINAL_STATES } from '../../shared/domain/session-states.mjs';

/** @typedef {import('../../shared/domain/resolution.mjs').Named} Named */

const MAX_WAIT_SECONDS = 240;
const DEFAULT_WAIT_SECONDS = 120;
const PLAN_ROUNDS = 3;
/** How long a ready session waits for its first screen to have something on it, and how much of it the answer brings. */
const FIRST_SCREEN_MS = 20_000;
const FIRST_SCREEN_NODES = 60;
const DEV_NAMES = /^(dev|desenv|development|desenvolvimento|local)$/;
const PHYSICAL_TERMS = new Set(['fisico', 'physical']);
const VIRTUAL_TERMS = new Set(['emulador', 'emulator', 'simulador', 'simulator']);
const RECENT_BRANCHES = 6;
const FAILED_STATES = new Set([...TERMINAL_STATES, 'STOPPING', 'STOP_FAILED']);

/** @typedef {{ field: string, options: Named[] }} Ask */

/** The person or the agent must act before the run can go on; `message` says what, `ask` names the field and the real options when one choice is enough. */
class Stop extends Error {
  /** @param {string} message @param {Ask} [ask] */
  constructor(message, ask) { super(message); this.ask = ask; }
}

const options = optionList;

/** A term the person used that names one item, or the question that names the options; a name that matches nothing clearly is asked, never guessed. @param {string} kind @param {string} term @param {Named[]} items @param {string} field */
function pick(kind, term, items, field) {
  const found = resolveTerm(term, items);
  if ('item' in found) return found.item;
  if ('many' in found) throw new Stop(`${kind} "${term}" combina com mais de um: ${options(found.many)}. Qual deles?`, { field, options: found.many });
  throw new Stop(`${kind} "${term}" não existe.${items.length ? ` Opções: ${options(items)}.` : ''}`, items.length > 1 ? { field, options: items } : undefined);
}

/** The project a term names; with `loose`, the main project of a request, a word only one project has also names it. A linked project must be named for real. @param {string} term @param {Named[]} items @param {boolean} [loose] */
function findProject(term, items, loose = false) {
  const found = resolveTerm(term, items);
  if ('item' in found) return found.item;
  if ('many' in found) throw new Stop(`"${term}" combina com mais de um projeto: ${options(found.many)}. Qual deles?`, { field: 'project', options: found.many });
  const near = loose ? bestMatch(term, items) : null;
  if (near) return near;
  throw new Stop(`Não achei o projeto "${term}". ${items.length ? (items.length > 1 ? `Qual deles: ${options(items)}?` : `Só há ${options(items)}.`) : 'Nenhum projeto cadastrado.'}`, items.length > 1 ? { field: 'project', options: items } : undefined);
}

export const isPhysical = (/** @type {any} */ device) => typeof device.physical === 'boolean' ? device.physical : device.state === 'ATTACHED' && !/^emulator-/.test(device.id) && !/^[A-F0-9-]{36}$/i.test(device.id);

/** @param {string} platform */
const physicalHelp = platform => platform === 'ios'
  ? 'Nenhum iPhone físico conectado. A pessoa precisa ligar o aparelho por cabo ou Wi-Fi, desbloquear e tocar em Confiar neste computador.'
  : 'Nenhum aparelho Android físico conectado. A pessoa precisa conectar o cabo, desbloquear e autorizar a depuração USB.';

/** @param {string} term @param {string} platform @param {(channel: string, payload: object) => Promise<any>} call @returns {Promise<{ id: string, name?: string, why?: string }>} */
async function chooseDevice(term, platform, call, boot = false) {
  /** @type {any[]} */
  const devices = await call('devices.list', { platform });
  const termWords = words(term);
  const exact = devices.find(device => device.id === term);
  if (exact) return { id: exact.id, name: exact.name };
  const one = (/** @type {string} */ kind, /** @type {any[]} */ found, /** @type {string} */ why) => {
    if (found.length > 1) throw new Stop(`Mais de um ${kind}: ${options(found)}. Qual deles?`, { field: 'device', options: found });
    return { id: found[0].id, name: found[0].name, why: `${found[0].name ?? found[0].id} — ${why}` };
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
    const chosen = one('aparelho virtual que dá para ligar', bootable, boot ? 'único virtual disponível, ligado agora' : 'único virtual disponível');
    if (!boot) return chosen;
    const booted = await call('devices.boot', { platform, device: chosen.id });
    return { id: booted?.id ?? chosen.id, name: chosen.name, why: chosen.why };
  }
  const named = pick('Aparelho', term, devices.filter(device => device.state !== 'IMAGE_MISSING'), 'device');
  return { id: named.id, name: named.name };
}

/** The only platform a project runs on that the field takes, when it has just one. @param {string} project @param {{ enum?: string[] } | undefined} field @param {(channel: string, payload: object) => Promise<any>} call */
/** The platforms the project folder's .mobile-runner.json offers: the source a run uses. @param {string} project @param {(channel: string, payload: object) => Promise<any>} call @returns {Promise<string[]>} */
export async function offeredPlatforms(project, call) {
  return runnablePlatforms(await call('session.options', { repositoryId: project, sourceMode: 'local' }));
}

/** Platforms the .mobile-runner.json makes runnable in some environment; the screen also lists the others, explained, but a run cannot use them. @param {any} options @returns {string[]} */
export function runnablePlatforms(options) {
  if (!options || options.noConfiguration) return [];
  const listed = Object.entries(options.platforms ?? {}).filter(([, config]) => config != null).map(([name]) => name);
  const cells = options.contract?.availability;
  if (!cells) return listed;
  return listed.filter(platform => Object.values(cells).some((/** @type {any} */ stages) => Object.values(stages).some((/** @type {any} */ byPlatform) => byPlatform?.[platform]?.available)));
}

export async function onlyPlatform(project, field, call) {
  const own = (await offeredPlatforms(project, call)).filter(name => !field?.enum || field.enum.includes(name));
  return own.length === 1 ? own[0] : undefined;
}

/** The environment nobody has to be asked about: the only one, or the only one for development. @param {Named[]} environments */
export const defaultEnvironment = environments => {
  const development = environments.filter(item => DEV_NAMES.test(fold(item.id)) || DEV_NAMES.test(fold(item.name)));
  return environments.length === 1 ? environments[0] : development.length === 1 ? development[0] : null;
};

/** @param {any} item @returns {string} */
function pendingText(item) {
  const action = item.action;
  if (action?.kind === 'stop-session') return `${item.message} Outra sessão usa isso: pare-a com session_stop session="${action.sessionId}" só se ela não for mais necessária, e chame session_run de novo.`;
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
const READY = new Set(['REMOTE_HTTP_READY', 'APP_LAUNCHED']);
// A host dev server answering is not the app open: the Runner's browser check (APP_READY, or appReady FAILED) settles it.
const isReady = (/** @type {any} */ session) => session.state === 'APP_READY' || (session.state === 'RUNNING' && READY.has(session.readiness));
const notOpened = (/** @type {any} */ session) => session.state === 'RUNNING' && session.readiness === 'HTTP_READY' && session.appReady === 'FAILED';
/** What the Runner's check saw when the app did not open, cut to one line. @param {any} session */
export const notOpenedText = session => {
  const cause = String(session.appReadyErrors?.[0] ?? '').replace(/\s+/g, ' ').trim();
  return `o servidor responde, mas o app não abriu na conferência do Runner${cause ? ` (${cause.length > 240 ? `${cause.slice(0, 240)}…` : cause})` : ''}`;
};
const isBuiltOnly = (/** @type {any} */ session) => session.state === 'RUNNING' && session.readiness === 'ARTIFACT_READY';

/** What the app shows when the session is ready, so "ready" is said of a screen that was read; without a control to read it, what to do next. It never turns the control on. @param {string} id @param {number} end @param {number} pollMs @param {(channel: string, payload: object) => Promise<any>} call */
async function firstScreen(id, end, pollMs, call) {
  const later = 'Use device_observe para ver a tela e session_summary para o estado e os erros.';
  for (const stop = Math.min(end, Date.now() + FIRST_SCREEN_MS); ;) {
    const report = await call('device.capabilities', { sessionId: id }).catch(() => null);
    if (!report || !['ready', 'preparing'].includes(report.state)) return later;
    const seen = report.state === 'ready' ? await call('device.observe', { sessionId: id, maxNodes: FIRST_SCREEN_NODES }).catch(() => null) : null;
    // The reading is its header and one line per element.
    if (seen?.text?.includes('\n')) return `Primeira tela (não precisa ler de novo):\n${seen.text}`;
    if (Date.now() >= stop) return `${report.state === 'preparing' ? 'O controle da tela ainda está abrindo' : 'O app abriu, mas a tela ainda está vazia'}. ${later}`;
    await new Promise(resolve => setTimeout(resolve, pollMs));
  }
}

/**
 * Waits for the session to be ready, failed or out of time; returns the line that tells the agent what happened and what to use next.
 * @param {string} id @param {number} seconds @param {number} pollMs @param {(channel: string, payload: object) => Promise<any>} call @param {{ session?: any }} [seen] the session as last read
 */
async function waitFor(id, seconds, pollMs, call, seen = {}) {
  const end = Date.now() + seconds * 1000;
  /** @type {any} */
  let session;
  for (;;) {
    session = (await call('session.list', {})).find((/** @type {any} */ item) => item.id === id);
    if (!session) return `Sessão ${id} não encontrada. Veja sessions_list.`;
    seen.session = session;
    if (isReady(session) || notOpened(session) || isBuiltOnly(session) || FAILED_STATES.has(session.state) || Date.now() >= end) break;
    await new Promise(resolve => setTimeout(resolve, pollMs));
  }
  const url = sessionUrl(session);
  if (isReady(session)) return `Sessão ${id}: pronta${url ? ` em ${url}` : ''}. ${await firstScreen(id, end, pollMs, call)}`;
  if (notOpened(session)) return `Sessão ${id}: ${notOpenedText(session)}. Veja a tela com device_observe e os erros com session_summary session="${id}".`;
  if (isBuiltOnly(session)) return `Sessão ${id}: app compilado, mas não foi instalado nem aberto num aparelho. Veja session_artifact para o arquivo e devices_list para os aparelhos.`;
  if (FAILED_STATES.has(session.state)) {
    const reason = session.reason ? ` ${/** @type {Record<string, string>} */ (errorMessages)[session.reason] ?? session.reason}${session.reasonDetail ? ` Causa: ${session.reasonDetail}` : ''}` : '';
    return `Sessão ${id}: ${session.state}.${reason} Veja a causa em session_summary session="${id}".`;
  }
  const opening = session.state === 'RUNNING' && session.readiness === 'HTTP_READY';
  return `Sessão ${id}: ${opening ? `o servidor responde${url ? ` em ${url}` : ''} e o app ainda está abrindo` : `ainda subindo (${session.state})`}. Chame session_run com session="${id}" para continuar esperando.`;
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
    const project = pick('Projeto ligado', args.project, linked, 'project');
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
 * @param {any} rawArgs @param {(channel: string, payload: object) => Promise<any>} call
 * @param {{ buildIntent: (args: any) => object, pollMs?: number, onAsk?: (ask: Ask) => void }} deps
 * @returns {Promise<string>}
 */
export async function runSession(rawArgs, call, { buildIntent, pollMs = 2000, onAsk }) {
  const seconds = Math.max(0, Math.min(rawArgs.waitSeconds ?? DEFAULT_WAIT_SECONDS, MAX_WAIT_SECONDS));
  /** @type {string[]} */
  const chosen = [];
  /** What is already understood stays in the question, so the follow-up only adds the missing piece. @param {string} missing @param {string} help @param {string} field */
  const ask = (missing, help, field, choices) => new Stop(`${chosen.length ? `Entendi: ${chosen.join('; ')}. ` : ''}Falta ${missing}. ${help} Chame session_run de novo com o mesmo pedido e ${field}.`, choices?.length > 1 ? { field, options: choices } : undefined);
  try {
    if (rawArgs.session) return await waitFor(rawArgs.session, seconds, pollMs, call);
    const heard = rawArgs.say ? interpretRun(String(rawArgs.say)) : null;
    const args = { ...rawArgs, project: rawArgs.project ?? heard?.project, platform: rawArgs.platform ?? heard?.platform, ref: rawArgs.ref ?? heard?.ref, device: rawArgs.device ?? heard?.device,
      linkTo: rawArgs.linkTo?.length ? rawArgs.linkTo : heard?.linkTo ?? [] };
    /** @type {any[]} */
    const catalog = await call('catalog.list', {});
    const projects = catalog.map(project => ({ id: project.id, name: project.manifest?.displayName, folder: project.checkoutPath?.split('/').pop() }));
    // Two projects share the name the person said, but only one runs on the platform asked: that one is meant.
    const runsOn = new Set(args.platform ? (await Promise.all(catalog.map(async project => (await offeredPlatforms(project.id, call).catch(() => [])).includes(args.platform) ? project.id : null))).filter(Boolean) : catalog.map(project => project.id));
    const onPlatform = projects.filter(project => runsOn.has(project.id));
    const candidates = args.platform ? onPlatform : projects;
    if (!args.project && candidates.length !== 1) throw ask('o projeto', projects.length ? `Projetos: ${options(projects)}.` : 'Nenhum projeto cadastrado.', 'project', projects);
    const narrowed = args.project && args.platform && onPlatform.length < projects.length ? resolveTerm(args.project, onPlatform) : null;
    const project = !args.project ? candidates[0] : narrowed && 'item' in narrowed ? narrowed.item : findProject(args.project, projects, true);
    chosen.push(`projeto ${label(project)}${args.project ? '' : ` — o único${args.platform ? ` com ${args.platform}` : ''}`}`);
    if (heard?.mode === 'install' && !args.ref) throw new Stop(`${chosen.length ? `Entendi: ${chosen.join('; ')}. ` : ''}Instalar o app no aparelho é com app_install; session_run roda Testar branch (informe a branch) ou Desenvolver (a pasta do projeto, com Live Reload). Qual dos dois?`);
    const testBranch = heard?.mode === 'branch' || Boolean(args.ref);
    if (testBranch && !args.ref) {
      /** @type {any} */
      const refs = await call('git.branches', { repositoryId: project.id });
      if (heard?.current && refs.current?.name) args.ref = refs.current.name;
      else {
        const recent = (refs.branches ?? []).slice(0, RECENT_BRANCHES).map((/** @type {any} */ branch) => ({ id: branch.name, name: branch.subject }));
        throw ask('a branch para Testar branch', recent.length ? `Branches recentes: ${options(recent)}.` : 'O projeto não tem branches.', 'ref', recent);
      }
      chosen.push(`branch ${args.ref} — a atual da pasta`);
    }
    const selection = { repositoryId: project.id, ...(args.ref ? { sourceMode: 'ref', ref: args.ref } : { sourceMode: 'local' }) };
    const projectOptions = await call('session.options', selection);
    if (!projectOptions) throw new Stop(`O projeto ${label(project)} não tem configuração para rodar. Use project_options para ver o motivo.`);

    const platforms = Object.entries(projectOptions.platforms ?? {}).filter(([, config]) => config != null).map(([name]) => name);
    if (!args.platform && platforms.length === 1) { args.platform = platforms[0]; chosen.push(`plataforma ${args.platform} — única do projeto`); }
    else if (!args.platform) throw ask('a plataforma', `Plataformas do projeto: ${platforms.join(', ') || 'nenhuma'}.`, 'platform', platforms.map(id => ({ id })));
    if (!platforms.includes(args.platform)) throw new Stop(`O projeto ${label(project)} não tem a plataforma ${args.platform}. Plataformas: ${platforms.join(', ') || 'nenhuma'}.`);
    if (heard?.platform || rawArgs.platform) chosen.push(`plataforma ${args.platform}`);

    const names = projectOptions.contract?.names?.environments ?? {};
    const environments = Object.keys(projectOptions.stages ?? {}).map(id => ({ id, name: names[id] }));
    let environment;
    const environmentTerm = rawArgs.environment ?? heard?.environment;
    const spoken = environmentTerm ? resolveTerm(environmentTerm, environments) : null;
    if (spoken && 'item' in spoken) environment = spoken.item;
    else if (environmentTerm) throw ask('o ambiente', `"${environmentTerm}" ${spoken && 'many' in spoken ? 'combina com mais de um ambiente' : 'não é um ambiente do projeto'}. Ambientes: ${options(environments)}.`, 'environment', environments);
    else {
      environment = defaultEnvironment(environments);
      if (!environment) throw ask('o ambiente', environments.length ? `Ambientes: ${options(environments)}.` : 'Nenhum ambiente configurado.', 'environment', environments);
      chosen.push(`ambiente ${label(environment)} — ${environments.length === 1 ? 'único' : 'o de desenvolvimento'}`);
    }
    if (spoken && 'item' in spoken) chosen.push(`ambiente ${label(environment)}`);

    /** @type {{ project: string, ref?: string }[]} */
    const linkTo = [];
    for (const link of args.linkTo) {
      const linked = findProject(link.project, projects.filter(item => item.id !== project.id));
      linkTo.push({ project: linked.id, ...(link.ref ? { ref: link.ref } : {}) });
      chosen.push(`ligado a ${label(linked)}${link.ref ? ` (${link.ref})` : ' (pasta dele)'}`);
    }

    const variantNames = projectOptions.contract?.names?.variants ?? {};
    const variants = [...new Set([...Object.keys(variantNames), ...(projectOptions.variants ?? [])])].map(id => ({ id, name: variantNames[id] }));
    let variant;
    if (args.variant) variant = pick('Variante', args.variant, variants, 'variant');
    else if (variants.length === 1) { variant = variants[0]; chosen.push(`variante ${label(variant)} — única`); }
    else if (variants.length > 1) {
      const linkedWords = new Set(linkTo.flatMap(link => words(link.project).concat(words(projects.find(item => item.id === link.project)?.folder))));
      const named = variantsIn((heard?.rest ?? []).filter(word => !linkedWords.has(word)), variants);
      if (named.length === 1) { variant = named[0]; chosen.push(`variante ${label(variant)}`); }
      else throw ask('a variante', `Variantes de ${label(project)}: ${options(variants)}.`, 'variant', variants);
    }
    if (variant && args.variant) chosen.push(`variante ${label(variant)}`);

    let device;
    if (args.device && args.platform !== 'web') {
      device = await chooseDevice(args.device, args.platform, call, true);
      if (device.why) chosen.push(`aparelho ${device.why}`);
    }

    const intent = buildIntent({ project: project.id, environment: environment.id, platform: args.platform, variant: variant?.id, ref: args.ref, device: device?.id, linkTo });
    const started = await planAndStart(intent, call);
    if (started.existing) chosen.push('já havia uma sessão igual em andamento: usei ela em vez de abrir outra');
    /** @type {{ session?: any }} */
    const seen = {};
    const outcome = await waitFor(started.id, seconds, pollMs, call, seen);
    const named = device?.name ?? seen.session?.device?.name;
    return `Iniciou ${startLine({ ref: args.ref, project: project.name ?? project.id, variant: variant ? variant.name ?? variant.id : undefined, platform: args.platform, device: named })}\nEscolhas: ${chosen.join('; ')}.\n${outcome}`;
  } catch (error) {
    if (error instanceof Stop) { if (error.ask) onAsk?.(error.ask); return error.message; }
    throw error;
  }
}

/** @param {(channel: string, payload: object) => Promise<any>} call */
const registeredProjects = async call => (/** @type {any[]} */ (await call('catalog.list', {}))).map(project => ({ id: project.id, name: project.manifest?.displayName, folder: project.checkoutPath?.split('/').pop() }));

/** Every tool that takes a project resolves it here: the id, or the question that names the options. @param {string} term @param {(channel: string, payload: object) => Promise<any>} call @returns {Promise<{ id: string } | { question: string, ask?: Ask }>} */
export async function resolveProject(term, call) {
  const projects = await registeredProjects(call);
  try { return { id: findProject(term, projects, true).id }; }
  catch (error) { if (error instanceof Stop) return { question: error.message, ask: error.ask }; throw error; }
}

/** The registered project a whole phrase names by its words, when exactly one does. @param {string} phrase @param {(channel: string, payload: object) => Promise<any>} call */
export async function projectInPhrase(phrase, call) { return bestMatch(phrase, await registeredProjects(call))?.id; }

/** The device a phrase names ("físico", "emulador", part of a name, an id) on a native platform: the id, or the question. @param {string} term @param {string} platform @param {(channel: string, payload: object) => Promise<any>} call @returns {Promise<{ id: string } | { question: string, ask?: Ask }>} */
export async function resolveDevice(term, platform, call) {
  try { return { id: (await chooseDevice(term, platform, call)).id }; }
  catch (error) { if (error instanceof Stop) return { question: error.message, ask: error.ask }; throw error; }
}
