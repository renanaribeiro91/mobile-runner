// @ts-check
import { slotsOf } from '../../../../contexts/sessions/domain/plan/phrase-parts.mjs';
import { label, optionList, resolveTerm } from '../../../../shared/domain/values/choice/resolution.mjs';
import { deviceNamedIn, isPhysical, resolveDevice } from '../devices/devices.mjs';
import { optionsFor } from './field-options.mjs';
import { defaultEnvironment, onlyPlatform } from '../projects/project-platforms.mjs';
import { projectInPhrase, resolveProject } from '../projects/projects.mjs';
import { resolveSession } from '../run/sessions.mjs';
import { SUBJECT_DEVICE } from './spoken-words.constants.mjs';

/** @typedef {import('./read-request.mjs').Asked} Asked */
/** @typedef {import('./read-request.mjs').Request} Request */

/** @param {Request} request @returns {Promise<Asked | undefined>} */
export async function settleProject({ tool, properties, call, args, notes, phrase }) {
  if (!('project' in properties) || ['session_link', 'session_run'].includes(tool.name) || 'session' in properties) return undefined;
  if (!args.project && phrase) args.project = await projectInPhrase(phrase, call);
  if (args.project) {
    const found = await resolveProject(args.project, call);
    if ('question' in found) return found;
    if (found.id !== args.project) notes.push(`Usei o projeto ${found.id} para "${args.project}".`);
    args.project = found.id;
  }
  return undefined;
}

/** @param {Request} request @returns {Promise<Asked | undefined>} */
export async function settleLinks({ properties, call, args, isRun }) {
  if (!('linkTo' in properties) || isRun || !args.linkTo) return undefined;
  for (const link of args.linkTo) {
    const found = await resolveProject(link.project, call);
    if ('question' in found) return found;
    link.project = found.id;
  }
  return undefined;
}

/** @param {Request} request @returns {Promise<Asked | undefined>} */
export async function settleSpokenEnvironment({ tool, properties, call, args, spokenEnvironment }) {
  if (!spokenEnvironment || !args.project) return undefined;
  const { options = [] } = await optionsFor('environment', properties.environment, args, call, tool);
  const found = resolveTerm(args.environment, options);
  if ('item' in found) args.environment = found.item.id;
  else return { question: `O ambiente "${args.environment}" não existe em ${args.project}. Ambientes: ${optionList(options)}. Qual deles?`, ask: { field: 'environment', options } };
  return undefined;
}

/** Whether the tool needs this field and nobody said it. @param {Request} request @param {string} field */
const fillsIn = ({ tool, properties, args }, field) => field in properties && args.project && !args[field] && (tool.inputSchema.required?.includes(field) || tool.fillsEnvironment);

/** The platform and the environment nobody has to be asked about. @param {Request} request @returns {Promise<Asked | undefined>} */
export async function settleDefaults(request) {
  const { tool, properties, call, args, notes } = request;
  if (fillsIn(request, 'platform')) {
    const onlyOne = await onlyPlatform(args.project, properties.platform, call);
    if (onlyOne) { args.platform = onlyOne; notes.push(`Usei a plataforma ${onlyOne}, a única do projeto.`); }
  }
  if (fillsIn(request, 'environment')) {
    const { options = [] } = await optionsFor('environment', properties.environment, args, call, tool);
    const chosen = defaultEnvironment(options);
    if (chosen) { args.environment = chosen.id; notes.push(`Usei o ambiente ${label(chosen)}, ${options.length === 1 ? 'o único' : 'o de desenvolvimento'}.`); }
  }
  return undefined;
}

/** @param {Request} request @returns {Promise<Asked | undefined>} */
export async function settleNamedDevice({ tool, properties, call, args, notes, phrase }) {
  if (!SUBJECT_DEVICE.has(tool.name) || args.device || !phrase) return undefined;
  const named = await Promise.all((['android', 'ios'].includes(args.platform) ? [args.platform] : ['android', 'ios']).map(async platform => ({ platform, device: await deviceNamedIn(phrase, platform, call) })));
  const [only, ...others] = named.filter(item => item.device);
  if (only && !others.length) { args.device = only.device; if (!args.platform && 'platform' in properties) args.platform = only.platform; }
  else if (tool.deviceFits && ['android', 'ios'].includes(args.platform)) {
    const physical = slotsOf(phrase).device;
    const fits = /** @type {any[]} */ (await call('devices.list', { platform: args.platform }).catch(() => [])).filter(device => tool.deviceFits(device) && (physical === 'físico' ? isPhysical(device) : physical ? !isPhysical(device) : true));
    if (fits.length === 1) { args.device = fits[0].id; notes.push(`Usei o aparelho ${fits[0].name ?? fits[0].id}, o único que serve.`); }
  }
  return undefined;
}

/** @param {Request} request @returns {Promise<Asked | undefined>} */
export async function settleDevice({ properties, call, args, isRun }) {
  if (!('device' in properties) || isRun || !args.device || !['android', 'ios'].includes(args.platform)) return undefined;
  const found = await resolveDevice(args.device, args.platform, call);
  if ('question' in found) return found;
  args.device = found.id;
  return undefined;
}

/** @param {Request} request @returns {Promise<Asked | undefined>} */
export async function settleSession({ tool, properties, call, args, notes, phrase, isRun }) {
  if (!('session' in properties) || isRun || (tool.sessionOptional && !args.session && args.project)) return undefined;
  const found = await resolveSession(args.session, call, phrase, tool.sessionPools);
  if ('question' in found && (!tool.sessionOptional || args.session)) return found;
  if ('id' in found) { if (found.note) notes.push(found.note); args.session = found.id; }
  return undefined;
}
