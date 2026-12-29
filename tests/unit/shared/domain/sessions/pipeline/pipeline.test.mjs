import test from 'node:test';
import assert from 'node:assert/strict';
import { contractVariableNames, expandArguments, expandForSpawn, hasFixedPort } from '../../../../../../src/shared/domain/sessions/pipeline/command-arguments.mjs';

test('escolha de flavor: nome do ambiente, mapa do cadastro ou escolha; só pede quando não dá para decidir', async () => {
  const { nativeChoice } = await import('../../../../../../src/shared/domain/sessions/pipeline/pipeline.mjs');
  const flavors = ['dsv', 'prd'];
  assert.deepEqual(nativeChoice('android', 'dsv', { flavors }), { kind: 'flavor', options: flavors, chosen: 'dsv', needed: false });
  assert.deepEqual(nativeChoice('android', 'prod', { flavors, mapped: 'prd' }), { kind: 'flavor', options: flavors, chosen: 'prd', needed: false });
  assert.deepEqual(nativeChoice('android', 'hml', { flavors }), { kind: 'flavor', options: flavors, chosen: undefined, needed: true });
  assert.deepEqual(nativeChoice('android', 'hml', { flavors, chosen: 'prd' }), { kind: 'flavor', options: flavors, chosen: 'prd', needed: false });
  assert.equal(nativeChoice('android', 'dsv', { flavors: [] }), null);
  assert.equal(nativeChoice('web', 'dsv', { flavors }), null);
});

test('escolha de scheme: o escolhido, o único, ou App; só pede com vários e nenhum App', async () => {
  const { nativeChoice } = await import('../../../../../../src/shared/domain/sessions/pipeline/pipeline.mjs');
  assert.equal(nativeChoice('ios', 'dsv', { schemes: ['Gallery'] }), null);
  assert.deepEqual(nativeChoice('ios', 'dsv', { schemes: ['App', 'App PRD'] }), { kind: 'scheme', options: ['App', 'App PRD'], chosen: 'App', needed: false });
  assert.deepEqual(nativeChoice('ios', 'dsv', { schemes: ['App DSV', 'App PRD'] }), { kind: 'scheme', options: ['App DSV', 'App PRD'], chosen: undefined, needed: true });
  assert.deepEqual(nativeChoice('ios', 'prod', { schemes: ['App DSV', 'App PRD'], chosen: 'App PRD' }), { kind: 'scheme', options: ['App DSV', 'App PRD'], chosen: 'App PRD', needed: false });
});

test('comando para mostrar: argumentos com espaço ficam entre aspas', async () => {
  const { commandText } = await import('../../../../../../src/shared/domain/sessions/pipeline/command-arguments.mjs');
  assert.equal(commandText(['npm', 'run', 'start:prod']), 'npm run start:prod');
  assert.equal(commandText(['node', 'scripts/x.mjs', 'App DSV']), 'node scripts/x.mjs "App DSV"');
});

test('expandForSpawn recusa variável que sobrou (bug de validação do contrato)', () => {
  assert.deepEqual(expandForSpawn(['a', '--p=${PORT}'], { PORT: '4200' }), ['a', '--p=4200']);
  assert.throws(() => expandForSpawn(['a', '${NOPE}'], {}), { code: 'PROJECT_CONTRACT_INVALID' });
});

test('o processo da sessão recebe só MR_*; PORT e HOST valem como argumento do comando', async () => {
  const { serverVariables, argumentVariables } = await import('../../../../../../src/contexts/build/domain/steps/server-variables.mjs');
  assert.deepEqual(Object.keys(serverVariables(4300)).sort(), ['MR_HOST', 'MR_PORT', 'MR_PUBLIC_URL']);
  assert.deepEqual(expandForSpawn(['npm', 'start', '--', '--port', '${PORT}', '--host=${HOST}'], argumentVariables(4300)), ['npm', 'start', '--', '--port', '4300', '--host=localhost']);
  assert.equal(argumentVariables(4300).HOST, 'localhost');
});

test('${NOME} vira o valor em qualquer argumento; nome desconhecido fica como está; a porta só é fixa sem ${PORT}', () => {
  const argv = ['npm', 'run', 'start', '--', '--public-host=http://localhost:${PORT}', '--x=${OUTRO}'];
  assert.deepEqual(expandArguments(argv, { PORT: '4300' }), ['npm', 'run', 'start', '--', '--public-host=http://localhost:4300', '--x=${OUTRO}']);
  assert.deepEqual(contractVariableNames(argv), ['PORT', 'OUTRO']);
  assert.equal(hasFixedPort(['npm', 'run', 'start']), true);
  assert.equal(hasFixedPort(argv), false);
  assert.equal(hasFixedPort(undefined), false);
});

test('argumentos com espaço seguem como um argumento só, do contrato ao processo e ao texto do log', async () => {
  const { parseProjectContract } = await import('../../../../../../src/contexts/projects/application/contract/reading/project-contract.mjs');
  const { resolveProjectRun } = await import('../../../../../../src/contexts/projects/domain/run/project-run.mjs');
  const { expandForSpawn, commandText } = await import('../../../../../../src/shared/domain/sessions/pipeline/command-arguments.mjs');
  const contract = parseProjectContract(JSON.stringify({ schemaVersion: 3, environments: { dsv: { web: { scripts: ['start'], args: ['--title', 'Meu App Local', '--port', '${PORT}'] } } } }));
  const { profile } = resolveProjectRun(contract, { environment: 'dsv', platform: 'web' });
  assert.deepEqual(profile.command, ['npm', 'run', 'start', '--', '--title', 'Meu App Local', '--port', '${PORT}']);
  const argv = expandForSpawn(profile.command, { PORT: '4200' });
  assert.deepEqual(argv.slice(4), ['--title', 'Meu App Local', '--port', '4200']);
  assert.equal(commandText(argv), 'npm run start -- --title "Meu App Local" --port 4200');
});
