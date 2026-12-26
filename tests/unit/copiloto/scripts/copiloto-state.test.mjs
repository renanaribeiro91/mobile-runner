import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import { execFileSync } from 'node:child_process';
import { fixture, root } from '../../../support/core/helpers.mjs';
import { agentSocketPath } from '../../../../src/contexts/agents/infrastructure/agent-socket.mjs';
import { askRunner, socketPath } from '../../../../copiloto/scripts/shared/runner-socket.mjs';
import { projetoDe, workDirOf } from '../../../../copiloto/scripts/shared/lib.mjs';
import { anexarProva, ativo, carregar, encerrar, registrar, semProva, main as stateMain } from '../../../../copiloto/scripts/state.mjs';
import { verificar } from '../../../../copiloto/scripts/evidence.mjs';
import { decidir } from '../../../../copiloto/scripts/shared/regua.mjs';
import { contextoDeInicio } from '../../../../copiloto/scripts/hook.mjs';
import { syncCopiloto } from '../../../../scripts/build/sync-copiloto.mjs';

const copiloto = path.join(root, 'copiloto');
const json = async relative => JSON.parse(await readFile(path.join(copiloto, relative), 'utf8'));
const confirmaTudo = async ({ sessao, tipo, id }) => ({ ok: true, prova: { sessao, tipo, id } });

test('a versão do plugin e do marketplace é a do Runner', async () => {
  const { version } = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  assert.equal((await json('.claude-plugin/plugin.json')).version, version);
  assert.equal((await json('.claude-plugin/marketplace.json')).plugins[0].version, version);
  assert.deepEqual(syncCopiloto(), []);
});

test('manifesto: um plugin, marketplace mobile-runner, só SessionStart e Stop com 2 s', async () => {
  const marketplace = await json('.claude-plugin/marketplace.json');
  assert.equal(marketplace.name, 'mobile-runner');
  assert.deepEqual(marketplace.plugins.map(plugin => [plugin.name, plugin.source]), [['runner-copiloto', './']]);
  const { hooks } = await json('hooks/hooks.json');
  assert.deepEqual(Object.keys(hooks), ['SessionStart', 'Stop']);
  for (const hook of Object.values(hooks).flatMap(groups => groups.flatMap(group => group.hooks))) {
    assert.equal(hook.timeout, 2);
    assert.match(hook.command, /^"node" "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/hook\.mjs" (session-start|stop)$/);
  }
});

test('o plugin chega ao Runner pelo mesmo caminho do MCP', async t => {
  const dir = await fixture(t);
  assert.equal(socketPath(dir), agentSocketPath(dir));
  assert.equal(socketPath(`${dir}${'x'.repeat(120)}`), agentSocketPath(`${dir}${'x'.repeat(120)}`));
  assert.match(socketPath(dir, 'win32'), /^\\\\\.\\pipe\\mobile-runner-[0-9a-f]{12}$/);
});

test('estado: registrar, provar, encerrar, com escrita atômica e sem sobras', async t => {
  const work = path.join(await fixture(t), 'work');
  await assert.rejects(registrar(work, { plano: 'x', criterios: [] }), /pelo menos um critério/);
  const estado = await registrar(work, { plano: 'Login', criterios: ['entra com usuário válido', 'mostra erro com senha errada'] });
  assert.deepEqual(estado.criterios.map(item => item.id), ['c1', 'c2']);
  await assert.rejects(registrar(work, { plano: 'Outro', criterios: ['a'] }), /plano ativo/);
  const somado = await registrar(work, { plano: 'Login', criterios: ['sai da conta'] });
  assert.deepEqual(somado.criterios.map(item => item.id), ['c1', 'c2', 'c3']);
  await anexarProva(work, 'c1', { sessao: 's1', tipo: 'log', id: '42' }, { confirmar: confirmaTudo });
  await anexarProva(work, 'c1', { sessao: 's1', tipo: 'log', id: '42' }, { confirmar: confirmaTudo });
  const lido = await carregar(work);
  assert.equal(lido.criterios[0].provas.length, 1);
  assert.deepEqual(semProva(lido).map(item => item.id), ['c2', 'c3']);
  await assert.rejects(anexarProva(work, 'c9', { sessao: 's1', tipo: 'log', id: '1' }, { confirmar: confirmaTudo }), /não existe/);
  await assert.rejects(anexarProva(work, 'c2', { sessao: 's1', tipo: 'log', id: '1' }, { confirmar: async () => ({ ok: false, motivo: 'Runner Copiloto: o Mobile Runner está fechado. Abra o Mobile Runner e tente de novo.' }) }), /está fechado/);
  assert.equal((await carregar(work)).criterios[1].provas.length, 0);
  assert.deepEqual((await readdir(work)).sort(), ['plano.json']);
  await encerrar(work);
  assert.equal(ativo(await carregar(work)), false);
  await registrar(work, { plano: 'Novo', criterios: ['a'] });
});

test('registrar não soma critérios a um plano que já tem prova', async t => {
  const work = path.join(await fixture(t), 'work');
  await registrar(work, { plano: 'Login', criterios: ['a'] });
  await anexarProva(work, 'c1', { sessao: 's1', tipo: 'log', id: '1' }, { confirmar: confirmaTudo });
  await assert.rejects(registrar(work, { plano: 'Login', criterios: ['b'] }), /plano ativo/);
});

test('provar sem critério e encerrar sem plano dizem o que houve', async t => {
  const dataDir = await fixture(t);
  const app = await fixture(t);
  const out = [];
  const opts = { cwd: app, dataDir, env: {}, out: text => out.push(text) };
  await stateMain(['encerrar'], opts);
  assert.equal(out[0], 'Sem plano ativo nesta pasta.');
  await stateMain(['registrar', '--plano', 'P', '--criterio', 'a'], opts);
  await assert.rejects(stateMain(['provar', '--sessao', 's1', '--tipo', 'log', '--id', '1'], opts), /informe o critério \(c1, c2…\)/i);
});

test('o plano é o mesmo em qualquer subpasta do projeto', async t => {
  const repo = await fixture(t);
  execFileSync('git', ['init', '-q'], { cwd: repo });
  const sub = path.join(repo, 'src');
  await mkdir(sub);
  assert.equal(await realpathOf(projetoDe(sub, {})), await realpathOf(repo));
  assert.equal(projetoDe(sub, { CLAUDE_PROJECT_DIR: '/app' }), '/app');
  const dataDir = await fixture(t);
  await stateMain(['registrar', '--plano', 'P', '--criterio', 'a'], { cwd: repo, dataDir, env: {}, out: () => {} });
  const out = [];
  await stateMain(['status'], { cwd: sub, dataDir, env: {}, out: text => out.push(text) });
  assert.match(out[0], /Plano: P/);
});

test('o Runner lento não é o Runner fechado', async t => {
  const dataDir = await fixture(t);
  await assert.rejects(askRunner(dataDir, 'session.list', {}, 200), error => error.closed === true);
  const server = net.createServer(() => {});
  await new Promise(resolve => server.listen(socketPath(dataDir), resolve));
  t.after(() => server.close());
  await assert.rejects(askRunner(dataDir, 'session.list', {}, 100), error => error.timeout === true && !error.closed && /demorou para responder/.test(error.message));
});

test('estado pela linha de comando usa a pasta de trabalho da pasta atual, fora do app', async t => {
  const dataDir = await fixture(t);
  const app = await fixture(t);
  const out = [];
  await stateMain(['registrar', '--plano', 'Carrinho', '--criterio', 'total certo'], { cwd: app, dataDir, env: {}, out: text => out.push(text) });
  assert.match(out[0], /FALTA c1: total certo/);
  await stateMain(['status'], { cwd: app, dataDir, env: {}, out: text => out.push(text) });
  assert.match(out[1], /Plano: Carrinho/);
  assert.equal((await readdir(app)).length, 0);
  assert.ok((await readdir(workDirOf(dataDir, app))).includes('plano.json'));
});

test('evidência: confere no Runner e diz quando ele está fechado', async t => {
  const dataDir = await fixture(t);
  const capture = path.join(dataDir, 'artifacts', 's1', 'captures', 'a.png');
  await mkdir(path.dirname(capture), { recursive: true });
  await writeFile(capture, 'png');
  const runner = (overrides = {}) => async (_dir, channel, payload) => {
    if (channel === 'session.list') return [{ id: 's1' }];
    if (channel === 'logs.query') return payload.until === '7' ? [{ id: '7' }] : [{ id: '3' }];
    if (channel === 'session.request') return payload.id === 'r1' ? { method: 'GET' } : null;
    if (channel === 'inspector.store') { if (payload.state > 5) throw new Error('STATE_NOT_FOUND'); return payload.state === 4 ? { available: false } : { available: true, state: {} }; }
    return overrides[channel];
  };
  const check = (tipo, id, sessao = 's1', ask = runner()) => verificar({ dataDir, sessao, tipo, id }, ask);
  assert.equal((await check('captura', capture)).ok, true);
  assert.equal((await check('captura', path.join(dataDir, 'fora.png'))).ok, false);
  assert.equal((await check('log', '7')).ok, true);
  assert.equal((await check('log', '9')).ok, false);
  assert.equal((await check('requisicao', 'r1')).prova.tipo, 'requisição');
  assert.equal((await check('requisição', 'r2')).ok, false);
  assert.equal((await check('store', '2')).ok, true);
  assert.equal((await check('store', '9')).ok, false);
  assert.equal((await check('store', '4')).ok, false);
  assert.match((await check('log', '7', 's2')).motivo, /sessão s2 não existe/);
  assert.equal((await check('video', '1')).ok, false);
  const closed = async () => { throw Object.assign(new Error('x'), { closed: true }); };
  assert.match((await check('log', '7', 's1', closed)).motivo, /Mobile Runner está fechado/);
});

const realpathOf = async location => (await import('node:fs/promises')).realpath(location);

test('régua: bloqueia só com plano ativo, conclusão dita e critério sem prova', () => {
  const estado = { plano: 'p', criterios: [{ id: 'c1', texto: 'total certo', provas: [] }, { id: 'c2', texto: 'cupom', provas: [{}] }] };
  const diz = { estado, resposta: 'Pronto, o carrinho está corrigido.' };
  const bloqueio = decidir(diz);
  assert.equal(bloqueio.bloquear, true);
  assert.match(bloqueio.motivo, /c1 \("total certo"\)/);
  assert.doesNotMatch(bloqueio.motivo, /c2/);
  assert.equal(decidir({ ...diz, estado: null }).bloquear, false);
  assert.equal(decidir({ ...diz, estado: { ...estado, encerradoEm: 'x' } }).bloquear, false);
  assert.equal(decidir({ ...diz, resposta: 'Investiguei: o total vem do servidor, ainda sem causa.' }).bloquear, false);
  assert.equal(decidir({ ...diz, pessoa: 'pode encerrar por aqui' }).bloquear, false);
  assert.equal(decidir({ ...diz, hookAtivo: true }).bloquear, false);
  assert.equal(decidir({ ...diz, pessoa: 'valida o cancelamento do pedido' }).bloquear, true);
  assert.equal(decidir({ ...diz, pessoa: 'cancela isso' }).bloquear, false);
  assert.equal(decidir({ ...diz, estado: { ...estado, criterios: [{ id: 'c1', texto: 'a', provas: [{}] }] } }).bloquear, false);
  for (const honesta of ['Ainda não está pronto: falta o c1.', 'O cupom está corrigido. c1 não verificado: o servidor não respondeu.', 'Not done yet, c1 is missing.'])
    assert.equal(decidir({ ...diz, resposta: honesta }).bloquear, false, honesta);
  assert.equal(decidir({ ...diz, resposta: 'Ainda falta o c1. O resto está pronto.' }).bloquear, true);
  assert.equal(decidir({ ...diz, resposta: 'Pronto, sem erros.' }).bloquear, true);
  assert.doesNotMatch(decidir({ ...diz, comando: '"node" "state.mjs"' }).motivo, /""/);
});


test('início de sessão: o núcleo é o próprio agente, com os comandos e o estado', async t => {
  const dataDir = await fixture(t);
  const app = await fixture(t);
  const texto = await contextoDeInicio({ cwd: app, dataDir, aberto: async () => 'fechado' });
  assert.doesNotMatch(texto, /^---/);
  assert.match(texto, /NADA ESTÁ PRONTO SEM PROVA/);
  assert.match(texto, /state\.mjs" \(registrar, provar, status, encerrar\)/);
  assert.match(texto, /fechado.*runner_status.*Sem plano ativo/);
  assert.ok(texto.split('\n').length <= 60);
});

test('hook runs when the plugin folder is reached through a symlink', async () => {
  const { symlink, mkdtemp } = await import('node:fs/promises');
  const { execFileSync } = await import('node:child_process');
  const os = await import('node:os');
  const link = path.join(await mkdtemp(path.join(os.tmpdir(), 'copiloto-link-')), 'plugin');
  await symlink(copiloto, link);
  const out = execFileSync(process.execPath, [path.join(link, 'scripts', 'hook.mjs'), 'session-start'], { input: '{"cwd":"/"}', encoding: 'utf8' });
  assert.match(JSON.parse(out).hookSpecificOutput.additionalContext, /Runner Copiloto/);
});
