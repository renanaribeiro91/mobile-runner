// @ts-check
import { pathName } from '../../../../shared/domain/values/text/path-name.mjs';
import { bestMatch, optionList, resolveTerm } from '../../../../shared/domain/values/choice/resolution.mjs';
import { Stop, orQuestion } from '../question/ask.mjs';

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
