import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { availability, calledScripts, declaredPlatforms, projectCell, resolveProjectRun, variableCells } from '../../../../../src/contexts/projects/domain/run/project-run.mjs';
import { resolveNode } from '../../../../../src/contexts/toolchain/infrastructure/node/resolve/resolve-node.mjs';
import { fixture } from '../../../../support/core/helpers.mjs';
import { contractProblemText } from '../../../../../src/contexts/projects/domain/contract/contract-problems.mjs';
import { draftProjectContract } from '../../../../../src/contexts/projects/application/contract/draft/draft-project-contract.mjs';
import { formatProjectContract, parseProjectContract } from '../../../../../src/contexts/projects/application/contract/reading/project-contract.mjs';
import { projectInstallCommand, providedOutput, requirements, withContractEnvironments, withContractNode, withContractPlatforms, withProjectFields } from '../../../../../src/contexts/projects/application/contract/reading/contract-fields.mjs';

const web = { scripts: ['config:local:dsv', 'start'], port: 4200 };
const simple = {
  schemaVersion: 3, node: '18.20.2', install: 'install:ci',
  environments: {
    dsv: { name: 'Desenvolvimento', web, android: { scripts: ['b:dsv:a'], flavor: 'dsv' }, ios: { scripts: ['b:dsv:i'] } },
    prd: { name: 'Produção', android: { scripts: ['build:ci:prd'], flavor: 'prd' } },
  },
  variables: [{ name: 'FULLSTORY_ORG_ID', environments: ['prd'] }, { name: 'API_TOKEN', optional: true }],
  provides: { name: 'remote:carrinho', path: '/remoteEntry.js' },
  requires: [{ name: 'remote:carrinho', variable: 'MFE_CARRINHO_URL' }],
};
const branded = {
  schemaVersion: 3,
  environments: { development: { name: 'Desenvolvimento' }, production: { name: 'Produção' } },
  variants: {
    carrinho: { name: 'Carrinho', environments: { development: { web: { scripts: ['start:carrinho'], args: ['--port', '${PORT}', '--host', '${HOST}'] }, android: { scripts: ['build:carrinho:dev'] } }, production: { android: { scripts: ['build:carrinho:prod'] } } } },
    loja: { name: 'Loja', environments: { development: { web: { scripts: ['start:loja'] } } } },
  },
};
const text = value => JSON.stringify(value, null, 2);
const failure = source => { try { parseProjectContract(source); } catch (error) { return error; } return null; };
const codeOf = value => failure(typeof value === 'string' ? value : text(value))?.code ?? null;

test('contrato ausente não muda nada; contratos válidos são lidos, com e sem variantes', () => {
  assert.equal(parseProjectContract(null), null);
  assert.equal(parseProjectContract(text(simple)).environments.dsv.web.port, 4200);
  assert.deepEqual(Object.keys(parseProjectContract(text(branded)).variants), ['carrinho', 'loja']);
});

test('esquema fechado: propriedade desconhecida diz a linha, a propriedade e a correção, nunca o valor', () => {
  const error = failure(text({ ...simple, run: { web: { command: 'segredo-abc' } } }));
  assert.equal(error.code, 'PROJECT_CONTRACT_INVALID');
  assert.equal(error.details.field, 'run');
  assert.ok(Number.isInteger(error.details.line) && error.details.line > 1);
  assert.match(error.details.fix, /Remova-a ou use uma destas: .*environments/);
  assert.doesNotMatch(JSON.stringify(error.details), /segredo-abc/);
  const old = failure(text({ ...simple, environments: { dsv: { web: { scripts: ['a'], command: 'npm start' } } } }));
  assert.equal(old.details.field, 'environments.dsv.web.command');
  assert.match(contractProblemText(old.details), /^Linha \d+, "environments\.dsv\.web\.command": a propriedade "command" não existe aqui\. Remova-a ou use uma destas: scripts, port, args\.$/);
  for (const key of ['overrides', 'run', 'when']) assert.equal(codeOf({ ...simple, [key]: {} }), 'PROJECT_CONTRACT_INVALID', key);
});

test('a linha aponta o item certo, também dentro de listas e de nomes escapados', () => {
  const source = '{\n  "schemaVersion": 3,\n  "environments": {\n    "dsv": {\n      "web": {\n        "scripts": [\n          "a",\n          7\n        ]\n      }\n    }\n  }\n}\n';
  const error = failure(source);
  assert.equal(error.details.field, 'environments.dsv.web.scripts[1]');
  assert.equal(error.details.line, 8);
  assert.match(error.details.problem, /deve ser um texto/);
  assert.equal(failure('{\n "a": 1,\n}').details.line, 3);
  assert.match(contractProblemText(failure('[]').details), /deve ser um objeto JSON/);
});

test('versão antiga, valores fora do formato e campos que faltam são recusados com a correção', () => {
  assert.match(failure(text({ ...simple, schemaVersion: 1 })).details.fix, /formato 3/);
  assert.match(failure(text({ ...simple, environments: { dsv: { web: {} } } })).details.problem, /falta a propriedade "scripts"/);
  assert.match(failure(text({ ...simple, environments: { web: {} } })).details.problem, /o nome "web" não é permitido/);
  assert.match(failure(text({ ...simple, environments: { Dsv: {} } })).details.fix, /formato \^\[a-z\]/);
  assert.equal(codeOf({ ...simple, environments: { dsv: { web: { scripts: [] } } } }), 'PROJECT_CONTRACT_INVALID');
  assert.equal(codeOf({ ...simple, environments: { dsv: { android: { scripts: ['a'], scheme: 'App' } } } }), 'PROJECT_CONTRACT_INVALID', 'scheme é do iOS');
  assert.equal(codeOf({ ...simple, environments: { dsv: { ios: { scripts: ['a'], flavor: 'dsv' } } } }), 'PROJECT_CONTRACT_INVALID', 'flavor é do Android');
  assert.equal(codeOf({ ...simple, environments: { dsv: { android: { scripts: ['a'], port: 4200 } } } }), 'PROJECT_CONTRACT_INVALID', 'port é da Web');
  assert.equal(codeOf({ ...simple, environments: { dsv: { web: { scripts: ['a b'] } } } }), 'PROJECT_CONTRACT_INVALID', 'script é um nome, não um comando');
  assert.equal(codeOf({ ...simple, environments: { dsv: { web: { scripts: ['a && b'] } } } }), 'PROJECT_CONTRACT_INVALID');
});

test('com variantes as plataformas ficam só nelas; sem variantes, só nos ambientes', () => {
  const both = failure(text({ ...branded, environments: { ...branded.environments, development: { ...branded.environments.development, web } } }));
  assert.equal(both.details.field, 'environments.development.web');
  assert.match(both.details.fix, /variants\.<variante>\.environments\.development/);
  const unknown = failure(text({ ...branded, variants: { carrinho: { environments: { hml: { web } } } } }));
  assert.equal(unknown.details.field, 'variants.carrinho.environments.hml');
  assert.match(unknown.details.problem, /"hml" não está declarado/);
  assert.equal(codeOf({ schemaVersion: 3, environments: { dsv: {} }, variants: {} }), 'PROJECT_CONTRACT_INVALID', 'variants vazio');
});

test('args só aceita ${PORT} e ${HOST}, e só na Web', () => {
  assert.equal(codeOf({ ...simple, environments: { dsv: { web: { scripts: ['start'], args: ['--port', '${PORT}', '--host=${HOST}'] } }, prd: { android: { scripts: ['b'] } } } }), null);
  const unknown = failure(text({ ...simple, environments: { dsv: { web: { scripts: ['start'], args: ['--x=${MR_PORT}'] } } } }));
  assert.equal(unknown.details.field, 'environments.dsv.web.args[0]');
  assert.match(unknown.details.problem, /\$\{MR_PORT\}/);
  assert.equal(codeOf({ ...simple, environments: { dsv: { android: { scripts: ['a'], args: ['x'] } } } }), 'PROJECT_CONTRACT_INVALID');
});

test('variáveis e requires: nomes reservados, ambientes, repetições e conflito entre os dois', () => {
  for (const name of ['MR_PORT', 'MR_SECRET_X']) assert.match(failure(text({ ...simple, variables: [{ name }] })).details.problem, /o Runner já fornece/);
  for (const name of ['PATH', 'NODE_OPTIONS']) assert.match(failure(text({ ...simple, variables: [{ name }] })).details.problem, /variável do sistema/);
  assert.equal(failure(text({ ...simple, variables: [{ name: 'X_KEY', environments: ['hml'] }] })).details.field, 'variables[0].environments');
  assert.equal(failure(text({ ...simple, variables: [{ name: 'X_KEY' }, { name: 'X_KEY' }] })).details.field, 'variables[1].name');
  for (const variable of ['PATH', 'MR_X', 'mfe_url']) assert.equal(codeOf({ ...simple, requires: [{ name: 'remote:x', variable }] }), 'PROJECT_CONTRACT_INVALID', variable);
  assert.equal(failure(text({ ...simple, requires: [{ name: 'remote:a', variable: 'A_URL' }, { name: 'remote:a', variable: 'B_URL' }] })).details.field, 'requires[1]');
  assert.equal(failure(text({ ...simple, requires: [{ name: 'remote:a', variable: 'API_TOKEN' }] })).details.field, 'requires[0].variable');
  for (const path of ['/../x.js', '/a/./b.js', '/%2e%2e/x.js']) assert.equal(codeOf({ ...simple, provides: { name: 'remote:x', path } }), 'PROJECT_CONTRACT_INVALID', path);
  assert.equal(codeOf({ ...simple, requires: [{ name: 'remote:x', variable: 'X_URL', optional: true }] }), 'PROJECT_CONTRACT_INVALID', 'sem propriedades livres');
});

test('o resolvedor dá os scripts em ordem: na Web o último é o servidor; no nativo todos preparam o build', () => {
  const document = parseProjectContract(text(simple));
  const scripts = Object.fromEntries(['config:local:dsv', 'start', 'b:dsv:a', 'b:dsv:i', 'build:ci:prd', 'install:ci'].map(name => [name, 'x']));
  const run = (environment, platform) => resolveProjectRun(document, { environment, platform }, { scripts });
  assert.deepEqual(run('dsv', 'web').profile, { steps: [['npm', 'run', 'config:local:dsv']], command: ['npm', 'run', 'start'], port: 4200 });
  assert.deepEqual(run('dsv', 'android').profile, { steps: [['npm', 'run', 'b:dsv:a']], flavor: 'dsv' });
  assert.deepEqual(run('dsv', 'ios').profile, { steps: [['npm', 'run', 'b:dsv:i']] });
  assert.deepEqual(run('prd', 'android').scripts, ['build:ci:prd']);
  assert.deepEqual(run('dsv', 'web').installCommand, ['npm', 'run', 'install:ci']);
  assert.equal(run('dsv', 'web').node, '18.20.2');
  assert.deepEqual(run('dsv', 'web').missing, []);
  assert.deepEqual(projectInstallCommand(document), ['npm', 'run', 'install:ci']);
  assert.equal(projectInstallCommand(null), undefined);
});

test('script que o package.json da versão não tem bloqueia, nomeando o que falta; o resto da Web usa args', () => {
  const document = parseProjectContract(text(simple));
  const missing = resolveProjectRun(document, { environment: 'dsv', platform: 'web' }, { scripts: { start: 'ng serve' } }).missing;
  assert.deepEqual(missing, ['config:local:dsv', 'install:ci']);
  const withArgs = resolveProjectRun(parseProjectContract(text(branded)), { environment: 'development', variant: 'carrinho', platform: 'web' });
  assert.deepEqual(withArgs.profile.command, ['npm', 'run', 'start:carrinho', '--', '--port', '${PORT}', '--host', '${HOST}']);
  assert.equal(withArgs.profile.steps, undefined);
});

test('matriz por variante e ambiente: o que está escrito é o que roda, e o que falta diz por quê', () => {
  const document = parseProjectContract(text(branded));
  const cell = (environment, variant, platform) => projectCell(document, { environment, variant, platform });
  assert.deepEqual(cell('production', 'carrinho', 'android').scripts, ['build:carrinho:prod']);
  assert.equal(cell('production', 'loja', 'android'), undefined);
  assert.equal(cell('development', 'outra', 'web'), undefined);
  const none = resolveProjectRun(document, { environment: 'production', variant: 'loja', platform: 'android' });
  assert.equal(none.declared, false);
  assert.equal(none.profile, undefined);
  assert.match(none.reason, /não configura Android para o ambiente "production" na variante "loja"/);
  const table = availability(document);
  assert.equal(table.carrinho.development.web.available, true);
  assert.equal(table.loja.production.web.available, false);
  assert.match(table.loja.production.web.reason, /loja/);
  assert.deepEqual(declaredPlatforms(document), ['web', 'android']);
  assert.deepEqual(calledScripts(document), ['start:carrinho', 'build:carrinho:dev', 'build:carrinho:prod', 'start:loja']);
  assert.deepEqual(availability(parseProjectContract(text(simple)))[''].dsv.android, { available: true });
  assert.equal(resolveProjectRun(null, { environment: 'dsv', platform: 'web' }).declared, false);
});

test('variáveis viram campos do ambiente; campos já definidos ficam; com a plataforma configurada a lista do contrato é a completa', () => {
  const document = parseProjectContract(text(simple));
  const base = { stageProfiles: ['dsv'], fieldDefinitions: [{ name: 'FULLSTORY_ORG_ID', sensitivity: 'public', stages: [], platforms: ['web'] }] };
  const merged = withProjectFields(base, document);
  assert.deepEqual(merged.stageProfiles, ['dsv', 'prd']);
  const byName = Object.fromEntries(merged.fieldDefinitions.map(field => [field.name, field]));
  assert.equal(byName.FULLSTORY_ORG_ID.sensitivity, 'public');
  assert.deepEqual(byName.API_TOKEN.stages, []);
  assert.equal(byName.API_TOKEN.optional, true);
  assert.equal(byName.API_TOKEN.sensitivity, 'secret');
  assert.deepEqual(byName.API_TOKEN.destination, { kind: 'process-env' });
  assert.equal(withProjectFields(base, null), base);
  const legacy = { name: 'OUTRA', sensitivity: 'secret', stages: ['dsv'], platforms: ['web'], destination: { kind: 'custom-destination', section: 's', key: 'OUTRA' } };
  const owned = withProjectFields({ stageProfiles: ['dsv'], fieldDefinitions: [legacy] }, document, { owns: true });
  assert.equal(owned.fieldDefinitions.some(field => field.name === 'OUTRA'), false);
  assert.deepEqual(owned.fieldDefinitions.find(field => field.name === 'FULLSTORY_ORG_ID').stages, ['prd']);
  assert.equal(withProjectFields({ stageProfiles: ['dsv'], fieldDefinitions: [legacy] }, document).fieldDefinitions.some(field => field.name === 'OUTRA'), true);
});

test('CI_ é prefixo reservado, em variables e em requires', () => {
  assert.match(failure(text({ ...simple, variables: [{ name: 'CI_BUILD_ID' }] })).details.problem, /CI_/);
  assert.equal(failure(text({ ...simple, requires: [{ name: 'remote:x', variable: 'CI_URL' }] })).details.field, 'requires[0].variable');
  assert.equal(codeOf({ ...simple, variables: [{ name: 'CIA_KEY' }] }), null);
});

test('escopo da variável: ambientes, variantes e plataformas se cruzam, e o cruzamento precisa de célula', () => {
  const scoped = variables => ({ ...branded, variables });
  const ok = parseProjectContract(text(scoped([{ name: 'DT_KEY', platforms: ['android', 'ios'] }, { name: 'CARRINHO_TOKEN', variants: ['carrinho'], environments: ['production'] }])));
  assert.deepEqual(variableCells(ok, ok.variables[0]).map(cell => `${cell.variant}/${cell.environment}/${cell.platform}`), ['carrinho/development/android', 'carrinho/production/android']);
  assert.deepEqual(variableCells(ok, ok.variables[1]).map(cell => `${cell.variant}/${cell.environment}/${cell.platform}`), ['carrinho/production/android']);
  assert.equal(failure(text(scoped([{ name: 'X_KEY', variants: ['nova'] }]))).details.field, 'variables[0].variants');
  assert.equal(failure(text(scoped([{ name: 'X_KEY', platforms: ['desktop'] }]))).details.field, 'variables[0].platforms[0]');
  assert.equal(failure(text({ ...simple, variables: [{ name: 'X_KEY', variants: ['carrinho'] }] })).details.field, 'variables[0].variants');
  const empty = failure(text(scoped([{ name: 'X_KEY', variants: ['loja'], platforms: ['ios'] }])));
  assert.equal(empty.details.field, 'variables[0]');
  assert.match(empty.details.problem, /nenhuma célula/);
  assert.equal(failure(text(scoped([{ name: 'X_KEY', variants: ['loja'], environments: ['production'] }]))).details.field, 'variables[0]');
  const fields = withProjectFields({ stageProfiles: [], fieldDefinitions: [] }, ok).fieldDefinitions;
  assert.deepEqual([fields[0].stages, fields[0].platforms], [['development', 'production'], ['android', 'ios']]);
  assert.deepEqual(fields[1].variants, ['carrinho']);
  assert.deepEqual(fields[1].stages, ['production']);
});

test('provides exige uma célula web', () => {
  const noWeb = { schemaVersion: 3, environments: { dsv: { android: { scripts: ['b'] } } }, provides: { name: 'remote:x', path: '/remoteEntry.js' } };
  assert.equal(failure(text(noWeb)).details.field, 'provides');
  assert.equal(codeOf({ ...noWeb, environments: { dsv: { web: { scripts: ['start'] } } } }), null);
});

test('provides e requires genéricos: o consumidor recebe o endereço do provedor na variável declarada', () => {
  const document = parseProjectContract(text(simple));
  assert.deepEqual(providedOutput(document), { label: 'remote:carrinho', path: '/remoteEntry.js' });
  assert.deepEqual(requirements(document), [{ name: 'remote:carrinho', variable: 'MFE_CARRINHO_URL' }]);
  assert.equal(providedOutput(parseProjectContract(text({ ...simple, provides: undefined }))), null);
  assert.deepEqual(requirements(null), []);
});

test('o arquivo é escrito formatado, com a ordem estável, e volta igual no parse', () => {
  const shuffled = { requires: simple.requires, environments: { prd: simple.environments.prd, dsv: { ios: simple.environments.dsv.ios, web: { port: 4200, scripts: web.scripts }, name: 'Desenvolvimento' } }, schemaVersion: 3 };
  const formatted = formatProjectContract(shuffled);
  assert.ok(formatted.endsWith('}\n'));
  assert.deepEqual(Object.keys(JSON.parse(formatted)), ['schemaVersion', 'environments', 'requires']);
  assert.deepEqual(Object.keys(JSON.parse(formatted).environments), ['prd', 'dsv'], 'a ordem dos ambientes é da pessoa');
  assert.deepEqual(Object.keys(JSON.parse(formatted).environments.dsv), ['name', 'web', 'ios']);
  assert.deepEqual(Object.keys(JSON.parse(formatted).environments.dsv.web), ['scripts', 'port']);
  const named = JSON.parse(formatProjectContract({ variants: { carrinho: { environments: {}, name: 'Carrinho' } }, variables: [{ environments: ['prd'], name: 'API_TOKEN' }] }));
  assert.deepEqual(Object.keys(named.variants.carrinho), ['name', 'environments'], 'o nome abre a variante');
  assert.deepEqual(Object.keys(named.variables[0]), ['name', 'environments'], 'o nome abre a variável');
  assert.deepEqual(parseProjectContract(formatted), JSON.parse(formatted));
  assert.equal(formatProjectContract(parseProjectContract(formatted)), formatted);
});

test('ambientes e plataformas do contrato valem para a versão: variantes e a plataforma nativa', () => {
  const manifest = { stages: { dsv: { angularConfiguration: 'development' } }, variants: [], platforms: { web: {}, android: null, ios: null } };
  const overlaid = withContractEnvironments(manifest, parseProjectContract(text(simple)));
  assert.deepEqual(Object.keys(overlaid.stages), ['dsv', 'prd']);
  assert.equal(overlaid.stages.dsv.angularConfiguration, 'development');
  assert.equal(overlaid.stages.prd.production, undefined);
  assert.deepEqual(withContractEnvironments(manifest, parseProjectContract(text(branded))).variants, ['carrinho', 'loja']);
  assert.equal(withContractEnvironments(manifest, null), manifest);
  assert.equal(withContractPlatforms(manifest, null), manifest);
  assert.equal(withContractPlatforms(manifest, { environments: { dsv: { web } } }), manifest);
  assert.deepEqual(withContractPlatforms(manifest, parseProjectContract(text(simple))).platforms, { web: {}, android: {}, ios: {} });
  assert.deepEqual(withContractPlatforms(manifest, parseProjectContract(text(branded))).platforms, { web: {}, android: {}, ios: null });
  const committed = { platforms: { web: {}, android: { gradleTask: 'assembleDebug' }, ios: null } };
  assert.deepEqual(withContractPlatforms(committed, parseProjectContract(text(simple))).platforms.android, { gradleTask: 'assembleDebug' });
});

async function draftFor(files, app = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'mr-draft-'));
  for (const [name, content] of Object.entries(files)) { await mkdir(path.dirname(path.join(dir, name)), { recursive: true }); await writeFile(path.join(dir, name), content); }
  const inspect = async () => ({ apps: [{ name: 'app', packageName: 'example-remote', packageRoot: '.', angularConfigurations: ['development', 'production'], ...app }] });
  return draftProjectContract(dir, { inspect });
}
const pkg = JSON.stringify({ scripts: { start: 'ng serve --port 4201' } });

test('rascunho de um projeto que expõe remote declara só o que oferece', async () => {
  const { contract, file } = await draftFor({ 'package.json': pkg, 'webpack.config.js': 'new ModuleFederationPlugin({ exposes: { "./m": "./m.ts" } })' });
  assert.equal(file, '.mobile-runner.json');
  assert.equal(contract.schemaVersion, 3);
  assert.deepEqual(contract.environments.development.web, { scripts: ['start'], port: 4201 });
  assert.deepEqual(contract.provides, { name: 'remote:example-remote', path: '/remoteEntry.js' });
  assert.equal(contract.requires, undefined);
});

test('rascunho de um projeto que consome remotes declara um requires por remote, sem provides', async () => {
  const { contract, notes } = await draftFor({ 'package.json': pkg, 'webpack.config.js': 'new ModuleFederationPlugin({ remotes: { catalog: "catalog@x", "user-area": "u@y" } })' });
  assert.deepEqual(contract.requires.map(item => item.variable), ['MFE_CATALOG_URL', 'MFE_USER_AREA_URL']);
  assert.equal(contract.requires[1].name, 'remote:user-area');
  assert.equal(contract.provides, undefined);
  assert.ok(notes.some(note => note.includes('Consome remotes')));
});

test('rascunho de um remote que também consome remote (manifesto de federation) declara o que oferece e o que precisa', async () => {
  const { contract } = await draftFor({ 'package.json': pkg, 'federation.config.js': 'withNativeFederation({ name: "x", exposes: { "./m": "./m.ts" } })',
    'public/federation.manifest.json': JSON.stringify({ catalog: 'http://localhost:4201/remoteEntry.json' }) });
  assert.equal(contract.provides.name, 'remote:example-remote');
  assert.deepEqual(contract.requires.map(item => item.variable), ['MFE_CATALOG_URL']);
});

test('rascunho com remotes que não dá para nomear cai no requires genérico REMOTE_URL', async () => {
  const { contract } = await draftFor({ 'package.json': pkg, 'webpack.config.js': 'new ModuleFederationPlugin({ remotes: computeRemotes() })' });
  assert.deepEqual(contract.requires.map(item => item.variable), ['REMOTE_URL']);
});

test('rascunho põe o build nativo só onde o app tem a plataforma e o script build', async () => {
  const native = await draftFor({ 'package.json': JSON.stringify({ scripts: { start: 'ng serve', build: 'ng build' } }) }, { capabilities: { android: 'STRUCTURE_VERIFIED', ios: 'UNVERIFIED' } });
  assert.deepEqual(native.contract.environments.development.android, { scripts: ['build'] });
  assert.equal(native.contract.environments.development.ios, undefined);
  assert.ok(native.notes.some(note => note.includes('"build"')));
  const noBuild = await draftFor({ 'package.json': pkg }, { capabilities: { android: 'STRUCTURE_VERIFIED' } });
  assert.equal(noBuild.contract.environments.development.android, undefined);
});

test('rascunho sem script de início avisa e não inventa a Web', async () => {
  const { contract, notes } = await draftFor({ 'package.json': JSON.stringify({ scripts: { build: 'x' } }) });
  assert.equal(contract.environments.development.web, undefined);
  assert.ok(notes.some(note => note.includes('não tem script de início')));
});

test('rascunho com .env.example enorme termina rápido (sem regex quadrática)', async () => {
  const started = performance.now();
  const { contract } = await draftFor({ 'package.json': pkg, '.env.example': `${'\n'.repeat(100000)}API_URL=x\n` });
  assert.ok(performance.now() - started < 1000);
  assert.deepEqual(contract.variables, [{ name: 'API_URL' }]);
});

test('rascunho ignora symlink, arquivo grande e nomes reservados do .env.example', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'mr-draft-'));
  await writeFile(path.join(dir, 'package.json'), pkg);
  await writeFile(path.join(dir, 'outside.txt'), 'STOLEN_NAME=1\n');
  await symlink(path.join(dir, 'outside.txt'), path.join(dir, '.env.example'));
  await writeFile(path.join(dir, 'webpack.config.js'), `${'x'.repeat(300 * 1024)} exposes: {}`);
  const inspect = async () => ({ apps: [{ name: 'app', packageName: 'x', packageRoot: '.', angularConfigurations: ['development'] }] });
  const linked = await draftProjectContract(dir, { inspect });
  assert.equal(linked.contract.variables, undefined);
  assert.equal(linked.contract.provides, undefined);
  const reserved = await draftFor({ 'package.json': pkg, '.env.example': 'PATH=/x\nMR_PORT=1\nPORT=1\nOK_NAME=1\n' });
  assert.deepEqual(reserved.contract.variables, [{ name: 'PORT' }, { name: 'OK_NAME' }]);
});

test('o rascunho sempre passa no próprio parse: porta fora da faixa, ambientes demais, nomes enormes', async () => {
  const configurations = ['_internal', 'development', ...Array.from({ length: 40 }, (_, index) => `env${index}`), 'x'.repeat(200)];
  const { contract } = await draftFor({ 'package.json': JSON.stringify({ scripts: { start: 'ng serve --port 80' } }) }, { angularConfigurations: configurations });
  assert.doesNotThrow(() => parseProjectContract(text(contract)));
  assert.equal(contract.environments.development.web.port, undefined);
  assert.ok(Object.keys(contract.environments).length <= 32);
  const flavors = Array.from({ length: 40 }, (_, index) => ({ name: `flavor${index}` }));
  const android = await draftFor({ 'package.json': pkg }, { native: { android: { flavors } } });
  assert.doesNotThrow(() => parseProjectContract(text(android.contract)));
  assert.ok(Object.keys(android.contract.environments).length <= 32);
});

test('rascunho em repositório com dois apps avisa e aceita escolher o app', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'mr-draft-'));
  await writeFile(path.join(dir, 'package.json'), pkg);
  const inspect = async () => ({ apps: [
    { name: 'first', packageName: 'a', packageRoot: '.', angularConfigurations: ['alpha'] },
    { name: 'second', packageName: 'b', packageRoot: '.', angularConfigurations: ['beta'] }] });
  const first = await draftProjectContract(dir, { inspect });
  assert.ok(first.notes.some(note => note.includes('2 apps')));
  assert.deepEqual(Object.keys(first.contract.environments), ['alpha']);
  const second = await draftProjectContract(dir, { inspect, app: 'second' });
  assert.deepEqual(Object.keys(second.contract.environments), ['beta']);
  assert.equal(second.notes.some(note => note.includes('2 apps')), false);
});

test('"node" do contrato aceita major, major.minor e exata; recusa o resto', () => {
  for (const node of ['22', '22.11', '22.11.0']) assert.equal(parseProjectContract(text({ ...simple, node })).node, node);
  for (const node of ['v22', '22.x', '>=22', 'lts/*', '22.11.0.1', '', 22]) assert.equal(codeOf({ ...simple, node }), 'PROJECT_CONTRACT_INVALID', String(node));
});

test('precedência do Node: "node" do contrato vence .nvmrc e engines; sem ele, o manifesto decide', async t => {
  const manifest = { nodeVersionSource: { kind: 'nvmrc' } };
  assert.equal(withContractNode(manifest, null), manifest);
  assert.equal(withContractNode(manifest, { node: undefined }), manifest);
  const fixed = withContractNode(manifest, { node: '22.11' });
  assert.deepEqual(fixed.nodeVersionSource, { kind: 'fixed', version: '22.11' });
  const root = await fixture(t), workspace = path.join(root, 'ws');
  await mkdir(workspace);
  await writeFile(path.join(workspace, '.nvmrc'), '1.0.0');
  await writeFile(path.join(workspace, 'package.json'), JSON.stringify({ engines: { node: '1.0.0' } }));
  // .nvmrc e engines apontam para uma versão inexistente; o contrato fixa a versão pedida.
  await assert.rejects(resolveNode(workspace, withContractNode(manifest, { node: '1.2.3' }), { runtimeDir: path.join(root, 'runtimes'), env: { HOME: root } }), { code: 'NODE_RUNTIME_MISSING', details: { version: '1.2.3' } });
  await assert.rejects(resolveNode(workspace, manifest, { runtimeDir: path.join(root, 'runtimes'), env: { HOME: root } }), { code: 'NODE_RUNTIME_MISSING', details: { version: '1.0.0' } });
});

test('rascunho sem Node declarado inclui "node" da imagem do CI, com nota, e passa no parse', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'mr-draft-'));
  await writeFile(path.join(dir, 'package.json'), pkg);
  await writeFile(path.join(dir, '.gitlab-ci.yml'), 'build:\n  image: cimg/node:18.20.2\n');
  const inspect = async () => ({ apps: [{ name: 'app', packageName: 'x', packageRoot: '.', angularConfigurations: ['development'] }] });
  const { contract, notes } = await draftProjectContract(dir, { inspect });
  assert.equal(contract.node, '18.20.2');
  assert.ok(notes.some(note => note.includes('.gitlab-ci.yml')));
  assert.equal(parseProjectContract(JSON.stringify(contract)).node, '18.20.2');
  const bare = await draftFor({ 'package.json': pkg });
  assert.equal(bare.contract.node, process.versions.node.split('.')[0]);
  const declared = await draftFor({ 'package.json': pkg }, { nodeEngine: '>=22' });
  assert.equal(declared.contract.node, undefined);
});


test('rascunho sem Node declarado inclui "node" da imagem do CI, com nota, e passa no parse', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'mr-draft-'));
  await writeFile(path.join(dir, 'package.json'), pkg);
  await writeFile(path.join(dir, '.gitlab-ci.yml'), 'build:\n  image: cimg/node:18.20.2\n');
  const inspect = async () => ({ apps: [{ name: 'app', packageName: 'x', packageRoot: '.', angularConfigurations: ['development'] }] });
  const { contract, notes } = await draftProjectContract(dir, { inspect });
  assert.equal(contract.node, '18.20.2');
  assert.ok(notes.some(note => note.includes('.gitlab-ci.yml')));
  assert.equal(parseProjectContract(JSON.stringify(contract)).node, '18.20.2');
  const bare = await draftFor({ 'package.json': pkg });
  assert.equal(bare.contract.node, process.versions.node.split('.')[0]);
  const declared = await draftFor({ 'package.json': pkg }, { nodeEngine: '>=22' });
  assert.equal(declared.contract.node, undefined);
});
