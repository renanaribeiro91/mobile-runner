// @ts-check
import { label } from '../../../../shared/domain/values/choice/resolution.mjs';
import { interpretRun } from '../../../../shared/domain/sessions/words/run-words.mjs';
import { Stop } from '../../request/question/ask.mjs';
import { planAndStart } from './plan-and-start.mjs';
import { chooseEnvironment, chooseLinks, choosePlatform, chooseProject, chooseRef, chooseRunDevice, chooseVariant, startedLine } from '../choices/run-choices.mjs';
import { waitFor } from './wait-for-session.mjs';
import { MAX_WAIT_SECONDS, DEFAULT_WAIT_SECONDS } from './run-session.constants.mjs';

/** @typedef {import('../../tools/catalog/tool.d.mts').Call} Call @typedef {import('../../request/question/ask.mjs').Ask} Ask */

/** The fields of the call, completed with what the person's words say. @param {any} given @param {any} heard */
const completed = (given, heard) => ({
  ...given, project: given.project ?? heard?.project, platform: given.platform ?? heard?.platform, ref: given.ref ?? heard?.ref, device: given.device ?? heard?.device,
  linkTo: given.linkTo?.length ? given.linkTo : heard?.linkTo ?? [],
});

/** @param {any} given @param {number} seconds @param {Call} call @param {{ buildIntent: (args: any) => object, pollMs: number }} deps */
async function start(given, seconds, call, { buildIntent, pollMs }) {
  const heard = given.say ? interpretRun(String(given.say)) : null;
  /** @type {string[]} */
  const chosen = [];
  const run = { given, heard, call, chosen, args: completed(given, heard) };
  const { project, projects } = await chooseProject(run);
  const ref = await chooseRef(run, project);
  const options = await call('session.options', { repositoryId: project.id, ...(ref ? { sourceMode: 'ref', ref } : { sourceMode: 'local' }) });
  if (!options) throw new Stop(`O projeto ${label(project)} não tem configuração para rodar. Use project_options para ver o motivo.`);
  const platform = choosePlatform(run, project, options);
  const environment = chooseEnvironment(run, options);
  const linkTo = chooseLinks(run, project, projects);
  const variant = chooseVariant(run, project, projects, options, linkTo);
  const device = await chooseRunDevice(run, platform);
  const started = await planAndStart(buildIntent({ project: project.id, environment: environment.id, platform, variant: variant?.id, ref, device: device?.id, linkTo }), call);
  if (started.existing) chosen.push('já havia uma sessão igual em andamento: usei ela em vez de abrir outra');
  /** @type {{ session?: any }} */
  const seen = {};
  const outcome = await waitFor(started.id, seconds, pollMs, call, seen);
  return `${startedLine({ ref, project, variant, platform, device: device?.name ?? seen.session?.device?.name })}\nEscolhas: ${chosen.join('; ')}.\n${outcome}`;
}

/**
 * Resolves a request in the person's words into one running session.
 * @param {any} given @param {Call} call
 * @param {{ buildIntent: (args: any) => object, pollMs?: number, onAsk?: (ask: Ask) => void }} deps
 * @returns {Promise<string>}
 */
export async function runSession(given, call, { buildIntent, pollMs = 2000, onAsk }) {
  const seconds = Math.max(0, Math.min(given.waitSeconds ?? DEFAULT_WAIT_SECONDS, MAX_WAIT_SECONDS));
  try {
    return given.session ? await waitFor(given.session, seconds, pollMs, call) : await start(given, seconds, call, { buildIntent, pollMs });
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
    if (error.ask) onAsk?.(error.ask);
    return error.message;
  }
}
