// @ts-check
import { fold } from '../../../../shared/domain/values/choice/resolution.mjs';
import { DEV_NAMES } from './project-platforms.constants.mjs';

/** @typedef {import('../../tools/catalog/tool.d.mts').Call} Call */
/** @typedef {import('../question/ask.mjs').Named} Named */

/** The platforms the project folder's .mobile-runner.json offers: the source a run uses. @param {string} project @param {Call} call @returns {Promise<string[]>} */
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

/** The only platform a project runs on that the field takes, when it has just one. @param {string} project @param {{ enum?: string[] } | undefined} field @param {Call} call */
export async function onlyPlatform(project, field, call) {
  const own = (await offeredPlatforms(project, call)).filter(name => !field?.enum || field.enum.includes(name));
  return own.length === 1 ? own[0] : undefined;
}

/** The environment nobody has to be asked about: the only one, or the only one for development. @param {Named[]} environments */
export const defaultEnvironment = environments => {
  const development = environments.filter(item => DEV_NAMES.test(fold(item.id)) || DEV_NAMES.test(fold(item.name)));
  return environments.length === 1 ? environments[0] : development.length === 1 ? development[0] : null;
};
