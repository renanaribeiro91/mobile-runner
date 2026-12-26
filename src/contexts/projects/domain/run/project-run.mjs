import { PLATFORM_NAMES } from './project-run.constants.mjs';
import { PLATFORMS } from '../../../../shared/domain/devices/platforms.constants.mjs';

/**
 * The one rule that turns the project's contract into what runs: project + version contract + environment
 * + variant + platform → the package.json scripts in order, and the options of that platform. Pure: callers
 * read the files and pass the document and the scripts of the version.
 */
const runScript = name => ['npm', 'run', name];

/** The platform entry the contract declares for the selection, or undefined. With variants the table is per variant. */
export function projectCell(document, { environment, variant, platform }) {
  const environments = document?.variants ? document.variants[variant]?.environments : document?.environments;
  return environments?.[environment]?.[platform];
}

const reasonFor = ({ environment, variant, platform }) =>
  `O arquivo do projeto não configura ${PLATFORM_NAMES[platform] ?? platform} para o ambiente "${environment}"${variant ? ` na variante "${variant}"` : ''}.`;

/** What the Runner runs for one platform: steps run to completion in order; on the Web the last script is the server. */
function runProfile(platform, cell) {
  if (platform !== 'web') {
    return { steps: cell.scripts.map(runScript), ...(cell.flavor ? { flavor: cell.flavor } : {}), ...(cell.scheme ? { scheme: cell.scheme } : {}) };
  }
  const last = cell.scripts.at(-1);
  const steps = cell.scripts.slice(0, -1).map(runScript);
  return { ...(steps.length ? { steps } : {}), command: [...runScript(last), ...(cell.args?.length ? ['--', ...cell.args] : [])], ...(cell.port ? { port: cell.port } : {}) };
}

/**
 * @param document the parsed contract (null when the version has none)
 * @param scripts the package.json scripts of the version; when given, `missing` names what the contract calls that it lacks
 */
export function resolveProjectRun(document, selection, { scripts } = {}) {
  if (!document) return { declared: false, scripts: [], missing: [] };
  const cell = projectCell(document, selection);
  const called = [...(cell?.scripts ?? []), ...(document.install ? [document.install] : [])];
  return {
    declared: Boolean(cell), ...(cell ? {} : { reason: reasonFor(selection) }),
    scripts: cell?.scripts ?? [],
    ...(cell ? { profile: runProfile(selection.platform, cell) } : {}),
    ...(document.node ? { node: document.node } : {}),
    ...(document.install ? { install: document.install, installCommand: runScript(document.install) } : {}),
    missing: scripts ? [...new Set(called)].filter(name => !Object.hasOwn(scripts, name)) : [],
  };
}

const entriesOf = document => (document?.variants ? Object.values(document.variants).map(variant => variant.environments) : [document?.environments])
  .flatMap(table => Object.values(table ?? {}));

/** Every platform the contract configures anywhere, for the platforms a version offers. */
export const declaredPlatforms = document => PLATFORMS.filter(platform => entriesOf(document).some(entry => entry[platform]));

/** Every [variant, environment, platform] cell the contract configures ('' variant without variants). */
export const configuredCells = document => (document?.variants ? Object.entries(document.variants) : [['', document]]).flatMap(([variant, body]) =>
  Object.entries(body?.environments ?? {}).flatMap(([environment, entry]) => PLATFORMS.filter(platform => entry[platform]).map(platform => ({ variant, environment, platform }))));

/** The configured cells a variable reaches: the intersection of its environments, variants and platforms (each absent = all). */
export const variableCells = (document, variable) => configuredCells(document).filter(cell => (!variable.environments || variable.environments.includes(cell.environment))
  && (!variable.variants || variable.variants.includes(cell.variant)) && (!variable.platforms || variable.platforms.includes(cell.platform)));

/** Every script the contract calls, in the order it first appears. */
export const calledScripts = document => [...new Set([...(document?.install ? [document.install] : []),
  ...entriesOf(document).flatMap(entry => PLATFORMS.flatMap(platform => entry[platform]?.scripts ?? []))])];

/** Per variant ('' without variants), environment and platform: whether the contract configures it, and why not. */
export function availability(document) {
  const variants = document.variants ? Object.keys(document.variants) : [''];
  return Object.fromEntries(variants.map(variant => [variant, Object.fromEntries(Object.keys(document.environments).map(environment => [environment,
    Object.fromEntries(PLATFORMS.map(platform => {
      const selection = { environment, variant, platform };
      return [platform, projectCell(document, selection) ? { available: true } : { available: false, reason: reasonFor(selection) }];
    }))]))]));
}
