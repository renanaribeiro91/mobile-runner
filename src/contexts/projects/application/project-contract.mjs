import { readFile, readdir, lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import Ajv from 'ajv/dist/2020.js';
import { RunnerError } from '../../../shared/domain/errors.mjs';
import { contractVariableNames } from '../../../shared/domain/pipeline.mjs';
import { configuredCells, declaredPlatforms, variableCells } from '../domain/project-run.mjs';

/**
 * The project's own contract (docs/referencia/contrato-do-projeto.md): which package.json scripts run in each
 * environment, variant and platform. Pure functions over the file text, so Plan and Start apply the same rule.
 */
export const PROJECT_CONTRACT_FILE = '.mobile-runner.json';
const PLATFORMS = ['web', 'android', 'ios'];
/** Names an argument may use as ${NAME}: only on the Web start script. */
export const RUNNER_ARGUMENT_VARIABLES = Object.freeze(['PORT', 'HOST']);
const SYSTEM_VARIABLES = new Set(['PATH', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'XDG_CACHE_HOME', 'CI', 'NG_CLI_ANALYTICS', 'WATCHPACK_POLLING', 'ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'NODE_PATH', 'NODE_TLS_REJECT_UNAUTHORIZED']);
const schema = JSON.parse(await readFile(new URL('../../../contracts/mobile-runner-project.schema.json', import.meta.url), 'utf8'));
const validate = new Ajv({ allErrors: false, verbose: true }).compile(schema);

/** Why a project may not define this variable name, or null when it may. */
const reservedProblem = name => name.startsWith('MR_') ? 'o Runner já fornece esta variável'
  : name.startsWith('CI_') ? 'começa com CI_, prefixo que o Runner reserva para as variáveis de build que ele entrega'
  : SYSTEM_VARIABLES.has(name) ? 'é uma variável do sistema, que o Runner não deixa o projeto redefinir' : null;

const declared = (ids, id) => Object.hasOwn(ids ?? {}, id);
const escapePointer = key => String(key).replace(/~/g, '~0').replace(/\//g, '~1');

/** Line of every property and array item of a valid JSON text, by JSON pointer. */
function pointerLines(text) {
  const lines = new Map();
  let at = 0, line = 1;
  const skip = () => { for (; at < text.length && /\s/.test(text[at]); at++) if (text[at] === '\n') line++; };
  const string = () => { const start = at++; while (text[at] !== '"') at += text[at] === '\\' ? 2 : 1; at++; return JSON.parse(text.slice(start, at)); };
  const value = pointer => {
    skip();
    if (text[at] === '{') {
      at++; skip();
      while (text[at] !== '}') {
        const keyLine = line, key = string(), child = `${pointer}/${escapePointer(key)}`;
        skip(); at++;
        lines.set(child, keyLine);
        value(child); skip();
        if (text[at] === ',') at++;
        skip();
      }
      at++;
    } else if (text[at] === '[') {
      at++; skip();
      for (let index = 0; text[at] !== ']'; index++) {
        const child = `${pointer}/${index}`;
        lines.set(child, line);
        value(child); skip();
        if (text[at] === ',') at++;
        skip();
      }
      at++;
    } else if (text[at] === '"') string();
    else while (at < text.length && !/[\s,}\]]/.test(text[at])) at++;
  };
  value('');
  return lines;
}

/** "environments.dsv.web.scripts[1]" for a JSON pointer; the file itself for the root. */
const propertyPath = pointer => pointer.split('/').slice(1).map(part => part.replace(/~1/g, '/').replace(/~0/g, '~'))
  .reduce((text, part) => /^\d+$/.test(part) ? `${text}[${part}]` : text ? `${text}.${part}` : part, '');

/** The sentence people read for a rejected contract: line, property, what is wrong and how to fix it. */
export function contractProblemText({ line, field, problem, fix } = {}) {
  return `${line ? `Linha ${line}` : ''}${line && field ? ', ' : ''}${field ? `"${field}"` : ''}${line || field ? ': ' : ''}${problem ?? 'arquivo inválido'}.${fix ? ` ${fix}` : ''}`;
}

const TYPES = { array: 'uma lista', object: 'um objeto', string: 'um texto', integer: 'um número inteiro', boolean: 'true ou false' };
/** The value rules in plain words; the rest of the sentence comes from the property's own description. */
const valueRule = error => ({
  type: () => `deve ser ${TYPES[error.params.type] ?? error.params.type}`,
  pattern: () => 'não segue o formato permitido',
  enum: () => `deve ser um destes: ${error.params.allowedValues?.join(', ')}`,
  minItems: () => `precisa de pelo menos ${error.params.limit} item(ns)`, maxItems: () => `aceita no máximo ${error.params.limit} itens`,
  minProperties: () => `precisa de pelo menos ${error.params.limit} entrada(s)`, maxProperties: () => `aceita no máximo ${error.params.limit} entradas`,
  minimum: () => `deve ser pelo menos ${error.params.limit}`, maximum: () => `deve ser no máximo ${error.params.limit}`,
  minLength: () => 'não pode ficar vazio', maxLength: () => `aceita no máximo ${error.params.limit} caracteres`,
  uniqueItems: () => 'não pode repetir itens', const: () => `deve ser ${JSON.stringify(error.params.allowedValue)}`,
}[error.keyword]?.() ?? `é inválido (${error.message})`);

/** Turns the first schema error into a precise problem: where it is and how to fix it. */
function schemaProblem(error) {
  const parent = error.instancePath;
  const named = error.propertyName;
  if (named !== undefined) {
    const rule = error.parentSchema?.propertyNames?.pattern ?? error.params?.pattern;
    return { pointer: `${parent}/${escapePointer(named)}`, problem: `o nome "${named}" não é permitido`, fix: rule ? `Use um nome no formato ${rule}, sem reservar web, android, ios ou default.` : undefined };
  }
  if (error.keyword === 'additionalProperties') {
    const property = error.params.additionalProperty, known = Object.keys(error.parentSchema?.properties ?? {});
    return { pointer: `${parent}/${escapePointer(property)}`, problem: `a propriedade "${property}" não existe aqui`, fix: known.length ? `Remova-a ou use uma destas: ${known.join(', ')}.` : 'Remova-a.' };
  }
  if (error.keyword === 'required') {
    const property = error.params.missingProperty;
    return { pointer: parent, problem: `falta a propriedade "${property}"`, fix: error.parentSchema?.properties?.[property]?.description ?? 'Declare a propriedade.' };
  }
  if (!parent && error.keyword === 'type') return { pointer: '', problem: 'o arquivo deve ser um objeto JSON', fix: 'Comece com { "schemaVersion": 3, "environments": { ... } }.' };
  if (error.keyword === 'const') return { pointer: parent, problem: valueRule(error), fix: 'Este Runner lê só o formato 3.' };
  return { pointer: parent, problem: valueRule(error), fix: error.parentSchema?.description };
}

function jsonErrorLine(text, error) {
  const direct = /line (\d+)/.exec(error?.message ?? '')?.[1];
  if (direct) return Number(direct);
  const position = /position (\d+)/.exec(error?.message ?? '')?.[1];
  return position === undefined ? undefined : text.slice(0, Number(position)).split('\n').length;
}

/** Every platform entry of the contract with its JSON pointer: [pointer, platform, entry]. */
const platformEntries = document => [
  ...Object.entries(document.environments).flatMap(([environment, body]) => PLATFORMS.filter(platform => body[platform]).map(platform => [`/environments/${escapePointer(environment)}/${platform}`, platform, body[platform]])),
  ...Object.entries(document.variants ?? {}).flatMap(([variant, body]) => Object.entries(body.environments).flatMap(([environment, platforms]) =>
    PLATFORMS.filter(platform => platforms[platform]).map(platform => [`/variants/${escapePointer(variant)}/environments/${escapePointer(environment)}/${platform}`, platform, platforms[platform]]))),
];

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
  if (document.variants) {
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
  for (const [pointer, platform, entry] of platformEntries(document)) {
    for (const [index, arg] of (entry.args ?? []).entries()) {
      const unknown = contractVariableNames([arg]).find(name => !RUNNER_ARGUMENT_VARIABLES.includes(name));
      if (unknown) throw invalid(`${pointer}/args/${index}`, `\${${unknown}} não é uma variável conhecida`, 'Em args só valem ${PORT} e ${HOST}.');
    }
    if (platform !== 'web' && entry.args) throw invalid(`${pointer}/args`, 'args só vale na Web', 'Remova args desta plataforma.');
  }
  const variables = document.variables ?? [], requires = document.requires ?? [];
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
  if (document.provides && !configuredCells(document).some(cell => cell.platform === 'web')) {
    throw invalid('/provides', 'provides precisa de ao menos uma célula web', 'O endereço é servido pelo servidor web do projeto: configure web em algum ambiente ou remova provides.');
  }
  for (const [index, item] of requires.entries()) {
    const reserved = reservedProblem(item.variable);
    if (reserved) throw invalid(`/requires/${index}/variable`, `${item.variable} ${reserved}`, 'Escolha outro nome.');
    if (requires.findIndex(other => other.name === item.name || other.variable === item.variable) !== index) throw invalid(`/requires/${index}`, 'cada nome e cada variável de requires aparece uma vez', 'Remova o item repetido.');
    if (variables.some(variable => variable.name === item.variable)) throw invalid(`/requires/${index}/variable`, `${item.variable} também está em variables`, 'A variável de requires é preenchida pelo Runner com o endereço do provedor: tire-a de variables.');
  }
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

const FEDERATION_FILES = ['webpack.config.js', 'webpack.config.cjs', 'webpack.config.mjs', 'webpack.config.ts', 'federation.config.js', 'federation.config.mjs', 'federation.config.json'];
const FEDERATION = /ModuleFederationPlugin|withModuleFederationPlugin|withNativeFederation|withFederation/;
const CI_NODE = /\bnode:v?(\d+(?:\.\d+){0,2})|\bnode-version:\s*['"]?v?(\d+(?:\.\d+){0,2})/;
const VERSION = /^v?(\d+(?:\.\d+){0,2})$/;
const CI_FILES = ['.gitlab-ci.yml', 'bitbucket-pipelines.yml', 'Jenkinsfile', 'Dockerfile'];
/** Where the Runner looks for a Node version, in this order after the contract, .nvmrc/.node-version and engines.node. */
export const NODE_DECLARERS = Object.freeze(['.mobile-runner.json ("node")', '.nvmrc', '.node-version', 'package.json (engines.node, volta.node)', '.tool-versions', ...CI_FILES, '.github/workflows/*.yml (setup-node, imagem node)']);

/**
 * Node version some file of the project declares besides the contract, .nvmrc and engines.node:
 * .tool-versions, volta, then the project's own CI/Docker image. `read(path)` takes a repository-relative path
 * and returns the text or null; `files` are the repository's file paths (to find the workflows).
 */
export async function discoverNodeVersion(read, { packageRoot = '.', files = [] } = {}) {
  const inRoot = name => path.posix.join(packageRoot, name);
  const tool = /^\s*node(?:js)?\s+v?(\d+(?:\.\d+){0,2})\s*$/m.exec(await read(inRoot('.tool-versions')) ?? '');
  if (tool) return { version: tool[1], source: '.tool-versions' };
  try {
    const volta = VERSION.exec(JSON.parse(await read(inRoot('package.json')) ?? '{}').volta?.node ?? '');
    if (volta) return { version: volta[1], source: 'package.json (volta.node)' };
  } catch { /* package.json is validated elsewhere */ }
  const workflows = files.filter(name => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(name)).sort().slice(0, 16);
  for (const name of [...CI_FILES, ...workflows]) {
    const found = CI_NODE.exec(await read(name) ?? '');
    if (found) return { version: found[1] ?? found[2], source: name };
  }
  return null;
}
const DRAFT_FILE_LIMIT = 256 * 1024;
const environmentId = name => name.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^[^a-z]+/, '').slice(0, 31) || null;

const MANIFEST_FILES = ['federation.manifest.json', 'src/assets/federation.manifest.json', 'public/federation.manifest.json', 'public/assets/federation.manifest.json'];
const MAX_REMOTE_INPUTS = 16;

/** Names of the remotes the app loads: a `remotes` map, `loadRemoteModule` calls, or a federation manifest. */
async function consumedRemoteNames(config, readText) {
  const names = new Set();
  for (const [, body] of config.matchAll(/\bremotes\s*:\s*\{([^}]*)\}/g)) for (const [, key] of body.matchAll(/(?:^|,)\s*['"]?([A-Za-z_$][\w$-]*)['"]?\s*:/g)) names.add(key);
  for (const [, name] of config.matchAll(/loadRemoteModule\(\s*(?:\{[^}]*?remoteName\s*:\s*)?['"]([\w$-]+)['"]/g)) names.add(name);
  for (const file of MANIFEST_FILES) {
    try { for (const key of Object.keys(JSON.parse(await readText(file) ?? 'null') ?? {})) if (/^[A-Za-z_$][\w$-]*$/.test(key)) names.add(key); } catch { /* not a manifest */ }
  }
  return [...names].slice(0, MAX_REMOTE_INPUTS);
}

/**
 * Suggests a .mobile-runner.json from what inspection found, for the person to review and save.
 * Never written by this function. Returns the contract and notes on what still needs a human decision.
 */
export async function draftProjectContract(checkoutPath, { inspect, app: appName } = {}) {
  const { inspectRepositoryPath } = await import('./inspect-projects.mjs');
  const report = await (inspect ?? inspectRepositoryPath)(checkoutPath, 'HEAD');
  const app = (appName ? report.apps?.find(item => item.name === appName) : null) ?? report.apps?.[0];
  if (!app) throw new RunnerError('ADAPTER_NOT_INSTALLED');
  const checkout = await realpath(checkoutPath);
  const root = path.join(checkout, app.packageRoot ?? '.');
  // The draft reads the working tree: only regular files inside the checkout, small, never through a symlink or FIFO.
  const readText = async (name, base = root) => {
    try {
      const file = path.join(base, name), info = await lstat(file);
      if (!info.isFile() || info.size > DRAFT_FILE_LIMIT) return null;
      const real = await realpath(file);
      return real.startsWith(checkout + path.sep) ? await readFile(real, 'utf8') : null;
    } catch { return null; }
  };
  let scripts = {};
  try { scripts = JSON.parse(await readText('package.json') ?? '{}').scripts ?? {}; } catch { /* invalid package.json: no script to suggest */ }
  const notes = [];
  if (!appName && report.apps.length > 1) notes.push(`O repositório tem ${report.apps.length} apps; o rascunho é de "${app.name}". Use o app certo e gere de novo se for outro.`);

  const start = ['start:local', 'runner:start', 'start', 'serve', 'dev'].find(name => Object.hasOwn(scripts, name));
  const port = Number(/(?:^|\s)--port(?:=|\s+)(\d+)(?=\s|$)/.exec(scripts[start] ?? '')?.[1]);
  const web = start ? { scripts: [start], ...(port >= 1024 && port <= 65535 ? { port } : {}) } : null;
  if (!start) notes.push('O package.json não tem script de início: crie um (start, serve ou dev) e escolha-o em cada ambiente.');
  else if (!web.port) notes.push('Se o script de início usa uma porta fixa, declare "port"; para o Runner escolher a porta, passe ${PORT} em "args".');
  const native = platform => app.capabilities?.[platform] === 'STRUCTURE_VERIFIED' && Object.hasOwn(scripts, 'build') ? { scripts: ['build'] } : null;
  const [android, ios] = [native('android'), native('ios')];
  if ((android || ios)) notes.push('Os ambientes nativos rodam o script "build" antes do build do Runner: troque pelo script de cada ambiente, se houver.');

  // Environments: exact Android flavors when there are any, else the app's own Angular configurations.
  const flavors = (app.native?.android?.flavors ?? []).map(flavor => flavor.name ?? flavor);
  const sources = flavors.length ? flavors : (app.angularConfigurations ?? []);
  const environments = {};
  for (const name of sources) {
    const id = environmentId(name);
    if (!id || ['web', 'android', 'ios', 'default'].includes(id) || environments[id]) continue;
    if (Object.keys(environments).length >= 32) { notes.push('Há mais de 32 ambientes possíveis: só os 32 primeiros foram incluídos.'); break; }
    environments[id] = { name: name.slice(0, 60), ...(web ? { web } : {}), ...(android ? { android } : {}), ...(ios ? { ios } : {}) };
  }
  if (!Object.keys(environments).length) { environments.dev = { name: 'Desenvolvimento', ...(web ? { web } : {}), ...(android ? { android } : {}), ...(ios ? { ios } : {}) }; notes.push('Nenhum ambiente encontrado: revise "environments".'); }
  if (environments.ci) notes.push('O ambiente "ci" veio das configurações do Angular; remova-o se não for um ambiente que se roda no Runner.');

  const contract = { schemaVersion: 3, environments };
  const federation = (await Promise.all(FEDERATION_FILES.map(name => readText(name)))).find(text => text && FEDERATION.test(text));
  if (federation) {
    const label = `remote:${environmentId(app.packageName ?? app.name) ?? 'app'}`;
    if (/\bexposes\s*:/.test(federation)) {
      contract.provides = { name: label, path: '/remoteEntry.js' };
      notes.push(`Expõe módulos (federation): confira o nome e o caminho do remoteEntry em provides.`);
    }
    const consumed = await consumedRemoteNames(federation, readText);
    if (consumed.length || /\bremotes\s*:|loadRemoteModule\(/.test(federation) || !/\bexposes\s*:/.test(federation)) {
      contract.requires = (consumed.length ? consumed : [null]).map(name => name
        ? { name: `remote:${environmentId(name) ?? 'nome'}`, variable: `MFE_${name.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_URL` }
        : { name: 'remote:nome', variable: 'REMOTE_URL' })
        .filter((item, index, all) => all.findIndex(other => other.name === item.name) === index);
      notes.push('Consome remotes (federation): confira o nome de cada item de requires com o provides do remote e faça o app ler a variável (o nome pode ser o que o projeto já usa).');
    }
  }
  const names = [...new Set([...(await readText('.env.example') ?? '').matchAll(/^[ \t]*(?:export[ \t]+)?([A-Z][A-Z0-9_]{1,80})[ \t]*=/gm)].map(match => match[1]))]
    .filter(name => !reservedProblem(name) && !(contract.requires ?? []).some(item => item.variable === name)).slice(0, 256);
  if (names.length) {
    contract.variables = names.map(name => ({ name }));
    notes.push('Variáveis vieram do .env.example: marque "optional" e limite "environments" onde couber.');
  }
  const declaresNode = app.nodeEngine || (app.evidence ?? []).some(fact => ['.nvmrc', '.node-version'].some(name => fact.relativePath === path.posix.join(app.packageRoot ?? '.', name)));
  if (!declaresNode) {
    // Without a declaration in the project itself, the best hint is the Node its own tool files, CI or Dockerfile already use.
    const workflowNames = (await readdir(path.join(checkout, '.github/workflows')).catch(() => [])).map(name => `.github/workflows/${name}`);
    const found = await discoverNodeVersion(name => readText(name, checkout), { packageRoot: app.packageRoot ?? '.', files: workflowNames });
    if (found) { contract.node = found.version; notes.push(`"node" veio de ${found.source}: confira se é a versão que o app usa.`); }
    if (!contract.node) {
      contract.node = process.versions.node.split('.')[0];
      notes.push(`O projeto não declara Node e nenhuma imagem node foi achada no CI: "node" é o major usado pelo Runner (${contract.node}). Revise.`);
    }
  }
  parseProjectContract(JSON.stringify(contract));
  return { contract: JSON.parse(formatProjectContract(contract)), notes, file: path.posix.join(app.packageRoot ?? '.', PROJECT_CONTRACT_FILE) };
}
