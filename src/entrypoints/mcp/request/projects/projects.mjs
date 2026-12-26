// @ts-check
import { pathName } from '../../../../shared/domain/values/text/path-name.mjs';
import { bestMatch, fold, optionList, resolveTerm } from '../../../../shared/domain/values/choice/resolution.mjs';
import { Stop, orQuestion } from '../question/ask.mjs';
import { DEV_NAMES } from './projects.constants.mjs';

/** @typedef {import('../../tools/catalog/tool.d.mts').Call} Call */
/** @typedef {import('../question/ask.mjs').Named} Named */

/** A registered project as a choice: its id, its name and the name of its folder. @param {any} project @returns {Named} */
export const asChoice = project => ({ id: project.id, name: project.manifest?.displayName, folder: project.checkoutPath && pathName(project.checkoutPath) });
/** @param {Call} call */
const registeredProjects = async call => (/** @type {any[]} */ (await call('catalog.list', {}))).map(asChoice);

/** The project a term names; with `loose`, the main project of a request, a word only one project has also names it. A linked project must be named for real. @param {string} term @param {Named[]} items @param {boolean} [loose] */
export function findProject(term, items, loose = false) {
  const found = resolveTerm(term, items);
  if ('item' in found) return found.item;
  if ('many' in found) throw new Stop(`"${term}" combina com mais de um projeto: ${optionList(found.many)}. Qual deles?`, { field: 'project', options: found.many });
  const near = loose ? bestMatch(term, items) : null;
  if (near) return near;
  throw new Stop(`Não achei o projeto "${term}". ${items.length ? (items.length > 1 ? `Qual deles: ${optionList(items)}?` : `Só há ${optionList(items)}.`) : 'Nenhum projeto cadastrado.'}`, items.length > 1 ? { field: 'project', options: items } : undefined);
}

/** Every tool that takes a project resolves it here: the id, or the question that names the options. @param {string} term @param {Call} call */
export async function resolveProject(term, call) {
  const projects = await registeredProjects(call);
  return orQuestion(async () => findProject(term, projects, true).id);
}

/** The registered project a whole phrase names by its words, when exactly one does. @param {string} phrase @param {Call} call */
export async function projectInPhrase(phrase, call) { return bestMatch(phrase, await registeredProjects(call))?.id; }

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
