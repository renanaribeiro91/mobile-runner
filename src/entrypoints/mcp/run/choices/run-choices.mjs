// @ts-check
import { startLine } from '../../../../contexts/projects/domain/version/version-label.mjs';
import { label, optionList, resolveTerm, words } from '../../../../shared/domain/values/choice/resolution.mjs';
import { variantsIn } from '../../../../shared/domain/sessions/words/run-words.mjs';
import { Stop, pick } from '../../request/question/ask.mjs';
import { chooseDevice } from '../../request/devices/devices.mjs';
import { asChoice, findProject } from '../../request/projects/projects.mjs';
import { defaultEnvironment, offeredPlatforms } from '../../request/projects/project-platforms.mjs';
import { RECENT_BRANCHES } from './run-choices.constants.mjs';

/**
 * Each choice of a run, from what the person said, what the fields say or what leaves no doubt; what is left open becomes a question.
 * @typedef {import('../../tools/catalog/tool.d.mts').Call} Call
 * @typedef {import('../../request/question/ask.mjs').Named} Named
 * @typedef {{ args: any, given: any, heard: any, call: Call, chosen: string[] }} Run `given` is the call as it came; `args` adds what was heard; `chosen` is what is already understood
 */

/** @param {Run} run */
const understood = ({ chosen }) => chosen.length ? `Entendi: ${chosen.join('; ')}. ` : '';

/** What is already understood stays in the question, so the follow-up only adds the missing piece. @param {Run} run @param {string} missing @param {string} help @param {string} field @param {Named[]} [choices] */
const ask = (run, missing, help, field, choices = []) =>
  new Stop(`${understood(run)}Falta ${missing}. ${help} Chame session_run de novo com o mesmo pedido e ${field}.`, choices.length > 1 ? { field, options: choices } : undefined);

/** @param {Run} run @returns {Promise<{ project: Named, projects: Named[] }>} */
export async function chooseProject(run) {
  const { args, call, chosen } = run;
  /** @type {any[]} */
  const catalog = await call('catalog.list', {});
  const projects = catalog.map(asChoice);
  // Two projects share the name the person said, but only one runs on the platform asked: that one is meant.
  const runs = args.platform ? await Promise.all(catalog.map(async project => (await offeredPlatforms(project.id, call).catch(() => [])).includes(args.platform))) : [];
  const candidates = args.platform ? projects.filter((_, at) => runs[at]) : projects;
  if (!args.project && candidates.length !== 1) throw ask(run, 'o projeto', projects.length ? `Projetos: ${optionList(projects)}.` : 'Nenhum projeto cadastrado.', 'project', projects);
  const narrowed = args.project && candidates.length < projects.length ? resolveTerm(args.project, candidates) : null;
  const project = !args.project ? candidates[0] : narrowed && 'item' in narrowed ? narrowed.item : findProject(args.project, projects, true);
  chosen.push(`projeto ${label(project)}${args.project ? '' : ` — o único${args.platform ? ` com ${args.platform}` : ''}`}`);
  return { project, projects };
}

/** The branch to test, or undefined to run the project's folder. @param {Run} run @param {Named} project @returns {Promise<string | undefined>} */
export async function chooseRef(run, project) {
  const { args, heard, call, chosen } = run;
  if (args.ref) return args.ref;
  if (heard?.mode === 'install') throw new Stop(`${understood(run)}Instalar o app no aparelho é com app_install; session_run roda Testar branch (informe a branch) ou Desenvolver (a pasta do projeto, com Live Reload). Qual dos dois?`);
  if (heard?.mode !== 'branch') return undefined;
  const refs = await call('git.branches', { repositoryId: project.id });
  if (!heard.current || !refs.current?.name) {
    const recent = (refs.branches ?? []).slice(0, RECENT_BRANCHES).map((/** @type {any} */ branch) => ({ id: branch.name, name: branch.subject }));
    throw ask(run, 'a branch para Testar branch', recent.length ? `Branches recentes: ${optionList(recent)}.` : 'O projeto não tem branches.', 'ref', recent);
  }
  chosen.push(`branch ${refs.current.name} — a atual da pasta`);
  return refs.current.name;
}

/** @param {Run} run @param {Named} project @param {any} projectOptions @returns {string} */
export function choosePlatform(run, project, projectOptions) {
  const { args, chosen } = run;
  const platforms = Object.entries(projectOptions.platforms ?? {}).filter(([, config]) => config != null).map(([name]) => name);
  if (!args.platform) {
    if (platforms.length !== 1) throw ask(run, 'a plataforma', `Plataformas do projeto: ${platforms.join(', ') || 'nenhuma'}.`, 'platform', platforms.map(id => ({ id })));
    chosen.push(`plataforma ${platforms[0]} — única do projeto`);
    return platforms[0];
  }
  if (!platforms.includes(args.platform)) throw new Stop(`O projeto ${label(project)} não tem a plataforma ${args.platform}. Plataformas: ${platforms.join(', ') || 'nenhuma'}.`);
  chosen.push(`plataforma ${args.platform}`);
  return args.platform;
}

/** @param {Run} run @param {any} projectOptions @returns {Named} */
export function chooseEnvironment(run, projectOptions) {
  const { given, heard, chosen } = run;
  const names = projectOptions.contract?.names?.environments ?? {};
  const environments = Object.keys(projectOptions.stages ?? {}).map(id => ({ id, name: names[id] }));
  const term = given.environment ?? heard?.environment;
  if (term) {
    const spoken = resolveTerm(term, environments);
    if (!('item' in spoken)) throw ask(run, 'o ambiente', `"${term}" ${'many' in spoken ? 'combina com mais de um ambiente' : 'não é um ambiente do projeto'}. Ambientes: ${optionList(environments)}.`, 'environment', environments);
    chosen.push(`ambiente ${label(spoken.item)}`);
    return spoken.item;
  }
  const environment = defaultEnvironment(environments);
  if (!environment) throw ask(run, 'o ambiente', environments.length ? `Ambientes: ${optionList(environments)}.` : 'Nenhum ambiente configurado.', 'environment', environments);
  chosen.push(`ambiente ${label(environment)} — ${environments.length === 1 ? 'único' : 'o de desenvolvimento'}`);
  return environment;
}

/** @param {Run} run @param {Named} project @param {Named[]} projects @returns {{ project: string, ref?: string }[]} */
export const chooseLinks = ({ args, chosen }, project, projects) => args.linkTo.map((/** @type {{ project: string, ref?: string }} */ link) => {
  const linked = findProject(link.project, projects.filter(item => item.id !== project.id));
  chosen.push(`ligado a ${label(linked)}${link.ref ? ` (${link.ref})` : ' (pasta dele)'}`);
  return { project: linked.id, ...(link.ref ? { ref: link.ref } : {}) };
});

/** @param {Run} run @param {Named} project @param {Named[]} projects @param {any} projectOptions @param {{ project: string }[]} linkTo @returns {Named | undefined} */
export function chooseVariant(run, project, projects, projectOptions, linkTo) {
  const { args, heard, chosen } = run;
  const names = projectOptions.contract?.names?.variants ?? {};
  const variants = [...new Set([...Object.keys(names), ...(projectOptions.variants ?? [])])].map(id => ({ id, name: names[id] }));
  if (args.variant) {
    const variant = pick('Variante', args.variant, variants, 'variant');
    chosen.push(`variante ${label(variant)}`);
    return variant;
  }
  if (variants.length < 2) {
    if (variants.length) chosen.push(`variante ${label(variants[0])} — única`);
    return variants[0];
  }
  // The words that named a linked project are not the variant's.
  const linkedWords = new Set(linkTo.flatMap(link => words(link.project).concat(words(projects.find(item => item.id === link.project)?.folder))));
  const named = variantsIn((heard?.rest ?? []).filter((/** @type {string} */ word) => !linkedWords.has(word)), variants);
  if (named.length !== 1) throw ask(run, 'a variante', `Variantes de ${label(project)}: ${optionList(variants)}.`, 'variant', variants);
  chosen.push(`variante ${label(named[0])}`);
  return named[0];
}

/** @param {Run} run @param {string} platform */
export async function chooseRunDevice({ args, call, chosen }, platform) {
  if (!args.device || platform === 'web') return undefined;
  const device = await chooseDevice(args.device, platform, call, true);
  if (device.why) chosen.push(`aparelho ${device.why}`);
  return device;
}

/** The first line of the answer: what started, in the words of the person. @param {{ ref?: string, project: Named, variant?: Named, platform: string, device?: string }} what */
export const startedLine = ({ ref, project, variant, platform, device }) =>
  `Iniciou ${startLine({ ref, project: project.name ?? project.id, variant: variant ? variant.name ?? variant.id : undefined, platform, device })}`;
