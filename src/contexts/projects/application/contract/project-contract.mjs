import Ajv from 'ajv/dist/2020.js';
import { readFile } from 'node:fs/promises';
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';
import { contractVariableNames } from '../../../../shared/domain/sessions/pipeline.mjs';
import { escapePointer, jsonErrorLine, pointerLines, propertyPath, schemaProblem } from '../../domain/contract-problems.mjs';
import { configuredCells, declaredPlatforms, variableCells } from '../../domain/project-run.mjs';

/**
 * The project's own contract (docs/referencia/contrato-do-projeto.md): which package.json scripts run in each
 * environment, variant and platform. Pure functions over the file text, so Plan and Start apply the same rule.
 */
export const PROJECT_CONTRACT_FILE = '.mobile-runner.json';

const PLATFORMS = ['web', 'android', 'ios'];

/** Names an argument may use as ${NAME}: only on the Web start script. */
export const RUNNER_ARGUMENT_VARIABLES = Object.freeze(['PORT', 'HOST']);

const SYSTEM_VARIABLES = new Set(['PATH', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'XDG_CACHE_HOME', 'CI', 'NG_CLI_ANALYTICS', 'WATCHPACK_POLLING', 'ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'NODE_PATH', 'NODE_TLS_REJECT_UNAUTHORIZED']);

const schema = JSON.parse(await readFile(new URL('../../../../contracts/mobile-runner-project.schema.json', import.meta.url), 'utf8'));

const validate = new Ajv({ allErrors: false, verbose: true }).compile(schema);

/** Why a project may not define this variable name, or null when it may. */
export const reservedProblem = name => name.startsWith('MR_') ? 'o Runner já fornece esta variável'
  : name.startsWith('CI_') ? 'começa com CI_, prefixo que o Runner reserva para as variáveis de build que ele entrega'
  : SYSTEM_VARIABLES.has(name) ? 'é uma variável do sistema, que o Runner não deixa o projeto redefinir' : null;

const declared = (ids, id) => Object.hasOwn(ids ?? {}, id);

/** Every platform entry of the contract with its JSON pointer: [pointer, platform, entry]. */
const platformEntries = document => [
  ...Object.entries(document.environments).flatMap(([environment, body]) => PLATFORMS.filter(platform => body[platform]).map(platform => [`/environments/${escapePointer(environment)}/${platform}`, platform, body[platform]])),
  ...Object.entries(document.variants ?? {}).flatMap(([variant, body]) => Object.entries(body.environments).flatMap(([environment, platforms]) =>
    PLATFORMS.filter(platform => platforms[platform]).map(platform => [`/variants/${escapePointer(variant)}/environments/${escapePointer(environment)}/${platform}`, platform, platforms[platform]]))),
];

/** With variants, the platforms live in them, and each one uses only declared environments. */
function checkVariants(document, invalid) {
  if (!document.variants) return;
  for (const [environment, body] of Object.entries(document.environments)) {
    const platform = PLATFORMS.find(name => body[name]);
    if (platform) throw invalid(`/environments/${escapePointer(environment)}/${platform}`, `"${platform}" está em environments, mas o arquivo tem variants`,
      `Com variantes, declare as plataformas em variants.<variante>.environments.${environment}; em environments fica só name.`);
  }
  for (const [variant, body] of Object.entries(document.variants)) {
    const unknown = Object.keys(body.environments).find(id => !declared(document.environments, id));
    if (unknown) throw invalid(`/variants/${escapePointer(variant)}/environments/${escapePointer(unknown)}`, `o ambiente "${unknown}" não está declarado`, 'Declare-o em environments ou remova esta entrada.');
  }
}

function checkArguments(document, invalid) {
  for (const [pointer, platform, entry] of platformEntries(document)) {
    for (const [index, arg] of (entry.args ?? []).entries()) {
      const unknown = contractVariableNames([arg]).find(name => !RUNNER_ARGUMENT_VARIABLES.includes(name));
      if (unknown) throw invalid(`${pointer}/args/${index}`, `\${${unknown}} não é uma variável conhecida`, 'Em args só valem ${PORT} e ${HOST}.');
    }
    if (platform !== 'web' && entry.args) throw invalid(`${pointer}/args`, 'args só vale na Web', 'Remova args desta plataforma.');
  }
}

function checkVariables(document, invalid) {
  const variables = document.variables ?? [];
  for (const [index, variable] of variables.entries()) {
    const reserved = reservedProblem(variable.name);
    if (reserved) throw invalid(`/variables/${index}/name`, `${variable.name} ${reserved}`, 'Escolha outro nome.');
    const unknown = (variable.environments ?? []).find(id => !declared(document.environments, id));
    if (unknown) throw invalid(`/variables/${index}/environments`, `o ambiente "${unknown}" não está declarado`, 'Declare-o em environments ou remova-o da lista.');
    if (variables.findIndex(other => other.name === variable.name) !== index) throw invalid(`/variables/${index}/name`, `${variable.name} aparece mais de uma vez`, 'Declare cada variável uma vez, listando os ambientes dela.');
    if (variable.variants && !document.variants) throw invalid(`/variables/${index}/variants`, 'o arquivo não tem variants', 'Declare variants no arquivo ou remova "variants" desta variável.');
    const unknownVariant = (variable.variants ?? []).find(id => !declared(document.variants, id));
    if (unknownVariant) throw invalid(`/variables/${index}/variants`, `a variante "${unknownVariant}" não está declarada`, 'Declare-a em variants ou remova-a da lista.');
    if ((variable.environments || variable.variants || variable.platforms) && !variableCells(document, variable).length) {
      throw invalid(`/variables/${index}`, 'o escopo desta variável não alcança nenhuma célula configurada',
        'Confira environments, variants e platforms: a variável só vale onde o arquivo configura o ambiente, a variante e a plataforma ao mesmo tempo.');
    }
  }
}

function checkProvides(document, invalid) {
  if (document.provides && !configuredCells(document).some(cell => cell.platform === 'web')) {
    throw invalid('/provides', 'provides precisa de ao menos uma célula web', 'O endereço é servido pelo servidor web do projeto: configure web em algum ambiente ou remova provides.');
  }
}

function checkRequires(document, invalid) {
  const requires = document.requires ?? [], variables = document.variables ?? [];
  for (const [index, item] of requires.entries()) {
    const reserved = reservedProblem(item.variable);
    if (reserved) throw invalid(`/requires/${index}/variable`, `${item.variable} ${reserved}`, 'Escolha outro nome.');
    if (requires.findIndex(other => other.name === item.name || other.variable === item.variable) !== index) throw invalid(`/requires/${index}`, 'cada nome e cada variável de requires aparece uma vez', 'Remova o item repetido.');
    if (variables.some(variable => variable.name === item.variable)) throw invalid(`/requires/${index}/variable`, `${item.variable} também está em variables`, 'A variável de requires é preenchida pelo Runner com o endereço do provedor: tire-a de variables.');
  }
}

/**
 * Parses and validates the file text; null when the project has no contract. Every rejection names the line and
 * the property, says what is wrong and how to fix it (details: field, line, problem, fix); never values.
 */
export function parseProjectContract(text) {
  if (text === null || text === undefined) return null;
  let document;
  try { document = JSON.parse(text); } catch (error) {
    throw new RunnerError('PROJECT_CONTRACT_INVALID', { field: '', line: jsonErrorLine(text, error), problem: 'o arquivo não é um JSON válido', fix: 'Confira vírgulas, aspas e chaves perto desta linha.' });
  }
  let lines;
  const invalid = (pointer, problem, fix) => {
    lines ??= pointerLines(text);
    let known = pointer;
    while (known && !lines.has(known)) known = known.slice(0, known.lastIndexOf('/'));
    return new RunnerError('PROJECT_CONTRACT_INVALID', { field: propertyPath(pointer), line: lines.get(known) ?? 1, problem, fix });
  };
  if (!validate(document)) {
    lines = pointerLines(text);
    const { pointer, problem, fix } = schemaProblem(validate.errors[0]);
    throw invalid(pointer, problem, fix);
  }
  for (const check of [checkVariants, checkArguments, checkVariables, checkProvides, checkRequires]) check(document, invalid);
  return document;
}

/** The file as the Runner writes it: stable order of properties, two spaces, final newline. */
export function formatProjectContract(document) {
  const order = ['$schema', 'schemaVersion', 'name', 'node', 'install', 'environments', 'variants', 'variables', 'provides', 'requires',
    'web', 'android', 'ios', 'scripts', 'port', 'args', 'flavor', 'scheme', 'path', 'variable', 'optional'];
  const rank = key => { const index = order.indexOf(key); return index < 0 ? order.length : index; };
  // Maps keyed by ids the project chose (environments, variants) keep their order; the rest follow the list above.
  const arrange = (value, free = false) => Array.isArray(value) ? value.map(item => arrange(item))
    : value && typeof value === 'object' ? Object.fromEntries((free ? Object.entries(value) : Object.entries(value).sort(([a], [b]) => rank(a) - rank(b)))
      .map(([key, item]) => [key, arrange(item, !free && ['environments', 'variants'].includes(key))])) : value;
  return `${JSON.stringify(arrange(document), null, 2)}\n`;
}

/** One rule for the Node version, shared by Plan and Start: the contract's "node" wins, then .nvmrc/.node-version, then engines.node. */
export function withContractNode(manifest, document) {
  return document?.node ? { ...manifest, nodeVersionSource: { kind: 'fixed', version: document.node } } : manifest;
}

/** The environments and variants the contract declares at the selected commit replace the ones seen at registration. */
export function withContractEnvironments(manifest, document) {
  if (!document?.environments) return manifest;
  const stages = Object.fromEntries(Object.keys(document.environments).map(name =>
    [name, { angularConfiguration: null, ...manifest.stages?.[name] }]));
  return { ...manifest, stages, variants: Object.keys(document.variants ?? {}) };
}

export function withContractPlatforms(manifest, document) {
  const generated = declaredPlatforms(document).filter(platform => platform !== 'web' && manifest.platforms?.[platform] == null);
  return generated.length ? { ...manifest, platforms: { ...manifest.platforms, ...Object.fromEntries(generated.map(platform => [platform, {}])) } } : manifest;
}

/**
 * Declared variables as configuration-contract fields delivered as process env. Names the configuration
 * contract already defines keep their existing definition. `owns`: the contract configures this platform, so
 * its variables list is complete and the built-in profile's fields do not apply there.
 */
export function withProjectFields(configurationContract, document, { owns = false } = {}) {
  if (!document) return configurationContract;
  const environments = Object.keys(document.environments);
  const stageProfiles = [...new Set([...configurationContract.stageProfiles, ...environments])];
  if (!document.variables?.length) return { ...configurationContract, stageProfiles };
  const kept = owns ? [] : configurationContract.fieldDefinitions;
  const known = new Set(kept.map(field => field.name));
  const added = document.variables.filter(variable => !known.has(variable.name)).map(variable => ({
    name: variable.name,
    sensitivity: 'secret',
    ...(variable.optional ? { optional: true } : {}),
    // An optional field with no restriction applies everywhere (stages []); one limited to some environments keeps the limit.
    // With variants or platforms the stages are the environments that have a configured cell inside the scope.
    stages: variable.variants || variable.platforms ? [...new Set(variableCells(document, variable).map(cell => cell.environment))] : variable.environments ?? (variable.optional ? [] : environments),
    platforms: variable.platforms ?? PLATFORMS,
    ...(variable.variants ? { variants: variable.variants } : {}),
    destination: { kind: 'process-env' },
    consumers: [PROJECT_CONTRACT_FILE],
    status: 'VERIFIED',
  }));
  return { ...configurationContract, stageProfiles, fieldDefinitions: [...kept, ...added] };
}

/** The project's own install script as a command, or undefined when it keeps the default. */
export const projectInstallCommand = document => document?.install ? ['npm', 'run', document.install] : undefined;

/** Projects this one can use running locally, each with the variable that receives its address. */
export const requirements = document => document?.requires ?? [];

/** The name the project offers to others while running, with its path; null when it offers none. */
export function providedOutput(document) {
  return document?.provides ? { label: document.provides.name, path: document.provides.path } : null;
}
