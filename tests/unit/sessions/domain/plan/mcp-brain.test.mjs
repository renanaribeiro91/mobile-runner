import test from 'node:test';
import assert from 'node:assert/strict';
import { slotsOf } from '../../../../../src/contexts/sessions/domain/plan/phrase-parts.mjs';
import os from 'node:os';
import { PassThrough } from 'node:stream';
import { prepare } from '../../../../../src/entrypoints/mcp/request/prepare/prepare.mjs';
import { handleMessage, serveMcp, tools } from '../../../../../src/mcp.mjs';
import { INTENTS, hear, route } from '../../../../../src/contexts/sessions/domain/plan/intents.mjs';
import { agentChannels } from '../../../../../src/contexts/agents/infrastructure/agent-socket.mjs';
import { agentValidators } from '../../../../../electron/ipc/validation/ipc-schemas.mjs';
import { protectedPortOwner } from '../../../../../src/contexts/sessions/application/stop/port-conflict.mjs';
import { preparingNow } from '../../../../../src/contexts/updates/application/updates.mjs';
import { channels } from '../../../../../electron/ipc/channels/ipc-channels.mjs';

const LOJA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', PAGAMENTOS = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', PARADA = 'cccccccc-cccc-cccc-cccc-cccccccccccc', PARADA_2 = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
const CODE = '11111111-2222-3333-4444-555555555555';
const catalog = [
  { id: 'loja-app', checkoutPath: '/w/mob-loja', manifest: { displayName: 'Loja Móvel', platforms: { web: {}, android: {} }, stages: { dev: {}, prod: {} } } },
  { id: 'pagamentos', checkoutPath: '/w/fed-pagamentos', manifest: { displayName: 'Pagamentos' } },
  { id: 'pagamentos-web', checkoutPath: '/w/pagamentos-web', manifest: { displayName: 'Pagamentos Web' } },
];
const live = (id, repositoryId, platform = 'web') => ({ id, repositoryId, platform, state: 'APP_READY', serverUrl: 'http://localhost:4200', readiness: 'HTTP_READY' });
const stopped = (id, repositoryId) => ({ id, repositoryId, platform: 'android', state: 'STOPPED' });
const options = { platforms: { web: {}, android: {} }, stages: { dev: {}, prod: {} }, variants: [], contract: { names: { environments: { dev: 'Desenvolvimento', prod: 'Produção' }, variants: {} } } };
const needs = (what, code = CODE) => payload => { if (payload.confirm !== code) throw Object.assign(new Error(), { code: 'CONFIRMATION_REQUIRED', details: { reason: `repita com confirm igual a ${code}` }, reason: `repita com confirm igual a ${code}` }); return what; };

/** A Runner that answers what a tool may ask; every call is recorded. */
function runner({ sessions = [live(LOJA, 'loja-app'), live(PAGAMENTOS, 'pagamentos')], answers = {} } = {}) {
  const seen = [];
  const table = {
    'catalog.list': () => catalog, 'session.list': () => sessions, 'session.options': () => options, 'session.linkable': () => [],
    'session.plan': () => ({ status: 'READY', planDigest: 'd'.repeat(64), items: [] }), 'session.start': () => ({ id: LOJA, state: 'STARTING' }),
    'cache.estimate': () => ({ groups: { dependencies: { bytes: 3 * 1024 ** 3, freed: 2 * 1024 ** 3 }, sessions: { bytes: 1024 ** 2, freed: 1024 ** 2 } } }),
    'cache.prune': needs({ bytesFreed: 2 * 1024 ** 3, failed: [], groups: {} }), 'session.remove': needs({ removed: [PARADA], kept: [] }), 'process.stopPortOwner': needs({ port: 4200, pid: 99 }),
    'catalog.add': () => ({ id: 'local.x-1', manifest: { displayName: 'X', platforms: { web: {} }, stages: { dev: {} } } }), 'catalog.remove': needs({ id: 'pagamentos', removed: true }),
    'contract.read': () => ({ file: '.mobile-runner.json', version: { mode: 'local' }, editable: true, present: true, text: '{}', contract: { schema: 1 }, scripts: ['start'] }),
    'contract.save': needs({ saved: true, file: '.mobile-runner.json', branch: 'main', missingScripts: [] }),
    'update.check': () => ({ current: '1.0.0', latest: '1.1.0', available: true, notes: 'Novidades' }), 'update.status': () => ({ step: 'ready', version: '1.1.0' }), 'update.prepare': () => ({ status: 'started' }), 'update.apply': needs({ status: 'started' }),
    'session.share': needs({ sessionId: LOJA, enabled: true, url: 'http://192.168.0.2:5000', expiresAt: '2026-12-15T12:00:00.000Z' }),
    'secrets.status': () => ({ fields: [{ key: 'API_URL', present: true }, { key: 'TOKEN', present: false }] }),
    'logs.query': () => [], 'session.stop': () => ({ state: 'STOPPING' }), 'device.operate': () => ({ resumo: 'Rede desligada' }), 'install.remove': () => ({ removed: ['x'] }),
    'device.observe': () => ({ obs: 4, nodes: [{ ref: 'e12', role: 'button', name: 'Entrar' }] }), 'device.act': () => ({ resumo: 'Toquei', mudou: true, obs: 5 }),
    ...answers,
  };
  const call = async (channel, payload) => { seen.push([channel, payload]); if (!table[channel]) throw Object.assign(new Error(), { code: 'RUNNER_IO_FAILURE' }); return table[channel](payload); };
  return { call, seen, channelCalls: name => seen.filter(([channel]) => channel === name).map(([, payload]) => payload) };
}
const rpc = (method, params, id = 1) => ({ jsonrpc: '2.0', id, method, params });
const use = async (name, args, fake = runner(), connection = {}) => {
  const response = await handleMessage(rpc('tools/call', { name, arguments: args }), fake.call, '1', connection);
  return { ...response.result, text: response.result.content.filter(item => item.type === 'text').map(item => item.text).join('\n') };
};
const ask = (say, fake, connection = {}, extra = {}) => use('runner_ask', { say, ...extra }, fake, connection);

/** One phrase for every tool, in the way a person says it. */
const PHRASES = {
  session_run: 'sobe a loja no navegador', runner_status: 'o runner está aberto?', projects_list: 'lista os projetos', project_options: 'quais branches tem',
  prerequisites_check: 'confere as ferramentas da máquina', prerequisite_install: 'instala o cocoapods', devices_list: 'quais aparelhos estão conectados', device_view: 'mostra a tela do emulador', phone_mirror: 'espelha o iphone',
  devices_boot: 'liga o emulador', devices_create: 'cria um emulador novo', devices_delete: 'apaga o emulador', device_open_outside: 'abre o emulador numa janela separada', device_close_outside: 'fecha a janela do emulador', device_restart: 'liga o emulador de novo', device_start_over: 'apaga o app do aparelho e instala do zero',
  session_plan: 'planeja a sessão', session_start: 'inicia com o plandigest', sessions_list: 'quais sessões estão rodando', app_install: 'instala o app.apk no celular',
  app_install_status: 'como está o andamento da instalação', session_stop: 'para a sessão', session_link: 'usa o publicado do pagamentos', session_verify: 'confere se os processos pararam',
  session_rerun: 'roda de novo', session_artifact: 'qual o app compilado', session_logs: 'mostra os erros', session_request: 'detalhes da requisição', inspector_dom: 'qual o css do elemento #alvo',
  inspector_storage: 'mostra o localstorage', inspector_sources: 'põe um breakpoint na linha 40 do app.js', inspector_performance: 'como está a memória', inspector_store: 'mostra o store do redux',
  session_summary: 'um resumo da sessão', session_screenshot: 'a última captura', device_capabilities: 'o que o claude pode fazer no aparelho', device_observe: 'lê a tela',
  device_act: 'toca em "Entrar"', device_flow: 'digita "ana" no campo Usuário, toca em Entrar e espera "Início" aparecer', device_app: 'quais apps estão instalados', device_environment: 'deixa sem internet', device_wait: 'espera "Bem-vindo" aparecer',
  session_capture: 'tira um print', session_record_start: 'começa a gravar', session_record_stop: 'para a gravação', session_evidence: 'monta as evidências',
  cache_estimate: 'quanto espaço o runner ocupa', cache_prune: 'limpa o espaço dos apps antigos', session_remove: 'apaga a sessão parada', port_free: 'a porta 4200 está ocupada, libera',
  project_add: 'cadastra o projeto da pasta ~/x', project_remove: 'remove o projeto pagamentos', contract_read: 'mostra o contrato do projeto', contract_save: 'salva o contrato do projeto',
  project_screens: 'quais caminhos salvos existem', code_find: 'onde fica no código "Meus pedidos"', runner_update: 'atualiza o runner', session_share: 'compartilha a sessão na rede', project_variables: 'quais variáveis faltam',
};

test('toda ferramenta, menos a de entrada, tem uma frase que o roteador entende e leva a ela', () => {
  assert.deepEqual(Object.keys(PHRASES).sort(), tools.filter(tool => tool.name !== 'runner_ask').map(tool => tool.name).sort());
  for (const [tool, phrase] of Object.entries(PHRASES)) {
    const found = route(phrase, { projectWords: new Set(['loja', 'pagamentos']) });
    assert.deepEqual(found, { tool }, `${phrase}: ${JSON.stringify(found)}`);
  }
  for (const intent of INTENTS) assert.ok(tools.some(tool => tool.name === intent.tool), intent.tool);
});

test('o que a frase dá a cada ferramenta: campos e palavras viram os argumentos dela', () => {
  const fields = (tool, phrase) => hear(tool, phrase).fields;
  assert.deepEqual(fields('device_act', 'toca em Entrar'), { action: 'tap', target: 'Entrar' });
  assert.deepEqual(fields('device_act', 'digita "ana@x.com" no campo Email'), { action: 'type', text: 'ana@x.com', target: 'Email' });
  assert.deepEqual(fields('device_act', 'rola pra baixo'), { action: 'scroll', direction: 'down' });
  assert.deepEqual(fields('device_act', 'volta'), { action: 'press', key: 'back' });
  assert.deepEqual(fields('device_flow', 'vai para a tela de Meus favoritos'), { goTo: 'Meus favoritos' });
  assert.deepEqual(fields('device_wait', 'espera "Bem-vindo" sumir'), { for: { text: 'Bem-vindo', gone: true } });
  assert.deepEqual(fields('device_flow', 'digita "ana, a 2ª" no campo Usuário, toca em Entrar e depois espera "Início" aparecer'),
    { steps: [{ action: 'type', text: 'ana, a 2ª', target: 'Usuário' }, { action: 'tap', target: 'Entrar' }, { wait: { text: 'Início' } }] });
  assert.deepEqual(fields('cache_prune', 'limpa as dependências e os registros'), { items: ['dependencies', 'records'] });
  assert.deepEqual(fields('cache_prune', 'limpa'), { items: [] });
  assert.deepEqual(fields('session_remove', 'apaga todas as sessões paradas'), { stopped: true });
  assert.deepEqual(fields('session_remove', 'apaga a sessão parada'), {});
  assert.deepEqual(fields('session_link', 'usa o publicado do pagamentos'), { source: 'published', project: 'pagamentos' });
  assert.deepEqual(fields('session_share', 'para de compartilhar a sessão'), { enabled: false });
  assert.deepEqual(fields('runner_update', 'tem versão nova do runner?'), { action: 'check' });
  assert.deepEqual(fields('app_install_status', 'cancela a instalação'), { cancel: true });
  assert.deepEqual(fields('port_free', 'libera a porta 8100'), { port: 8100 });
  assert.deepEqual(fields('project_add', 'cadastra a pasta /work/loja'), { path: '/work/loja' });
  const slots = hear('session_plan', 'loja no iphone físico na branch feature/x em hml').slots;
  assert.deepEqual([slots.platform, slots.device, slots.ref, slots.environment], ['ios', 'físico', 'feature/x', 'hml']);
});

test('o mesmo pedido em inglês, sem acento e com erros comuns chega à mesma ferramenta', () => {
  const same = [['how much space does the runner use', 'cache_estimate'], ['clean up disk space', 'cache_prune'], ['stop the session', 'session_stop'], ['show the network errors', 'session_logs'], ['take a screenshot', 'session_capture'],
    ['quanto espaco o runner ocupa', 'cache_estimate'], ['limpa o espaco dos apps antigos', 'cache_prune'], ['apaga a sessao parada', 'session_remove'], ['a porta 4200 ta ocupada, libera', 'port_free'], ['atualiza o Runner', 'runner_update'],
    ['PARA A SESSAO', 'session_stop'], ['  mostra   os  erros  ', 'session_logs']];
  for (const [phrase, tool] of same) assert.deepEqual(route(phrase), { tool }, phrase);
  assert.deepEqual(route('bla bla'), { none: true });
});

test('"do zero" só apaga o app com a frase de apagar ou reinstalar o app: rodar ou criar do zero não chega em device_start_over', () => {
  for (const said of ['roda a loja do zero', 'cria um emulador do zero', 'sobe a loja no android do zero', 'monta o simulador do zero', 'começa a sessão do zero']) assert.notEqual(route(said, { projectWords: new Set(['loja']) }).tool, 'device_start_over', said);
  for (const said of ['apaga o app e instala do zero', 'reinstala o app do zero no emulador', 'wipe the app and start over']) assert.deepEqual(route(said), { tool: 'device_start_over' }, said);
});

test('runner_ask: os pedidos de exemplo chegam ao canal certo com os parâmetros certos', async () => {
  const stop = runner();
  const reply = await ask('para a sessão da loja', stop);
  assert.deepEqual(stop.channelCalls('session.stop'), [{ sessionId: LOJA }]);
  assert.match(reply.text, /^Entendi: Parar sessão \(session_stop\)/);
  assert.match(reply.text, /Parei|STOPPING/);

  const errors = runner({ sessions: [live(LOJA, 'loja-app')] });
  await ask('mostra os erros de rede', errors);
  assert.deepEqual(errors.channelCalls('logs.query')[0], { sessionId: LOJA, channels: ['http'], statusMin: 400, minSeverity: 'debug', limit: 50 });

  const tap = runner({ sessions: [live(LOJA, 'loja-app')] });
  const tapped = await ask('toca em Entrar', tap);
  assert.deepEqual(tap.channelCalls('device.act')[0], { sessionId: LOJA, action: 'tap', target: 'Entrar' });
  assert.equal(tap.channelCalls('device.observe').length, 0, 'o elemento é achado na leitura da própria ação, sem observar antes');
  assert.match(tapped.text, /Toquei/);

  const offline = runner({ sessions: [live(LOJA, 'loja-app')] });
  await ask('deixa sem internet', offline);
  assert.deepEqual(offline.channelCalls('device.operate')[0], { sessionId: LOJA, kind: 'network', op: 'offline', params: { enabled: true } });

  const run = runner({ sessions: [], answers: { 'session.list': () => [live(LOJA, 'loja-app')] } });
  const ran = await ask('roda a loja no android com pagamentos ligado', run);
  const intent = run.channelCalls('session.plan')[0];
  assert.deepEqual([intent.repositoryId, intent.platform, intent.links], ['loja-app', 'android', [{ repositoryId: 'pagamentos', sourceMode: 'local' }]]);
  assert.match(ran.text, /Escolhas: projeto loja-app/);

  const added = runner();
  await ask('cadastra o projeto da pasta ~/x', added);
  assert.deepEqual(added.channelCalls('catalog.add'), [{ path: `${os.homedir()}/x` }]);
});

test('runner_ask: o que apaga ou muda a máquina sempre pede a aprovação da pessoa antes e só age com o código', async () => {
  const destructive = [
    ['limpa o espaço dos apps antigos', 'cache.prune', { groups: ['sessions', 'artifacts', 'oldVersions'] }], ['apaga a sessão parada', 'session.remove', { sessionIds: [PARADA] }], ['a porta 4200 tá ocupada, libera', 'process.stopPortOwner', { port: 4200 }],
    ['remove o projeto pagamentos-web', 'catalog.remove', { id: 'pagamentos-web' }], ['compartilha a sessão da loja na rede', 'session.share', { sessionId: LOJA, enabled: true }], ['atualiza o runner', 'update.apply', {}],
  ];
  for (const [say, channel, payload] of destructive) {
    const fake = runner({ sessions: [live(LOJA, 'loja-app'), live(PAGAMENTOS, 'pagamentos'), stopped(PARADA, 'loja-app')] });
    const first = await ask(say, fake);
    assert.equal(first.isError, true, say);
    assert.match(first.text, /CONFIRMATION_REQUIRED/, say);
    assert.deepEqual(fake.channelCalls(channel)[0], payload, say);
    const second = await ask(say, fake, {}, { confirm: CODE });
    assert.notEqual(second.isError, true, `${say}: ${second.text}`);
    assert.deepEqual(fake.channelCalls(channel)[1], { ...payload, confirm: CODE }, say);
  }
});

test('runner_ask: pedido ambíguo ou incompleto vira pergunta com as opções reais, e a resposta seguinte só completa', async () => {
  const connection = {};
  const fake = runner({ sessions: [live(LOJA, 'loja-app'), live(PAGAMENTOS, 'pagamentos')] });
  const first = await ask('para a sessão', fake, connection);
  assert.notEqual(first.isError, true);
  assert.match(first.text, /mais de uma sessão em execução[\s\S]*1\. Loja Móvel web - session:[\s\S]*2\. Pagamentos web - session:/);
  assert.equal(fake.channelCalls('session.stop').length, 0);
  const second = await ask('a dos pagamentos', fake, connection);
  assert.deepEqual(fake.channelCalls('session.stop'), [{ sessionId: PAGAMENTOS }]);
  assert.match(second.text, /session_stop/);
  assert.equal(connection.memory, null);

  const clean = runner();
  const open = await ask('limpa', clean, connection);
  assert.notEqual(open.isError, true);
  assert.match(open.text, /Dependências dos projetos[\s\S]*Versões do Node[\s\S]*Android[\s\S]*Registros e gravações[\s\S]*Cópias do Live Reload[\s\S]*Apps compilados e restos de versões antigas/);
  assert.equal(clean.channelCalls('cache.prune').length, 0);
  const answered = await ask('os apps antigos', clean, connection);
  assert.deepEqual(clean.channelCalls('cache.prune')[0], { groups: ['sessions', 'artifacts', 'oldVersions'] });
  assert.match(answered.text, /CONFIRMATION_REQUIRED/);

  const stoppedTwo = runner({ sessions: [live(LOJA, 'loja-app'), stopped(PARADA, 'loja-app'), stopped(PARADA_2, 'pagamentos')] });
  const which = await ask('apaga a sessão parada', stoppedTwo, connection);
  assert.match(which.text, /Qual sessão parada excluir\?[\s\S]*Loja Móvel android STOPPED[\s\S]*Pagamentos android STOPPED/);
  assert.equal(stoppedTwo.channelCalls('session.remove').length, 0);
  await ask('a dos pagamentos', stoppedTwo, connection);
  assert.deepEqual(stoppedTwo.channelCalls('session.remove')[0], { sessionIds: [PARADA_2] });
  const all = await ask('apaga todas as sessões paradas', stoppedTwo, connection);
  assert.deepEqual(stoppedTwo.channelCalls('session.remove')[1], { sessionIds: [PARADA, PARADA_2] });
  assert.match(all.text, /CONFIRMATION_REQUIRED/);
  const two = runner();
  const ambiguous = await ask('remove o projeto pag', two, connection);
  assert.match(ambiguous.text, /Qual projeto\?\n1\. Loja Móvel[\s\S]*2\. Pagamentos - project: "pagamentos"\n3\. Pagamentos Web - project: "pagamentos-web"/);
  assert.equal(two.channelCalls('catalog.remove').length, 0);
  await ask('pagamentos-web', two, connection);
  assert.deepEqual(two.channelCalls('catalog.remove')[0], { id: 'pagamentos-web' });

  const none = await ask('qualquer coisa sem sentido', runner(), connection);
  assert.notEqual(none.isError, true);
  assert.match(none.text, /Não entendi.*por exemplo:[\s\S]*limpa o espaço/);
});

test('runner_ask: pedido que cabe em duas ferramentas pergunta qual e junta a resposta ao pedido', async () => {
  const connection = {};
  const fake = runner({ sessions: [live(LOJA, 'loja-app')] });
  const first = await ask('limpa o cache', fake, connection);
  assert.match(first.text, /pode ser mais de uma coisa:/);
  assert.match(first.text, /Liberar espaço \(cache_prune\)/);
  assert.match(first.text, /Mudar estado do aparelho \(device_environment\)/);
  assert.equal(fake.seen.filter(([channel]) => ['cache.prune', 'device.operate'].includes(channel)).length, 0);
  const settled = await ask('do runner', fake, connection);
  assert.equal(fake.channelCalls('device.operate').length, 0);
  assert.equal(fake.channelCalls('cache.prune').length, 0);
  assert.match(settled.text, /Entendi: Liberar espaço \(cache_prune\)[\s\S]*falta items/);
});

test('chamar duas vezes seguidas e pedir com campos e frase em conflito: o campo vence e a resposta diz', async () => {
  const connection = {};
  const fake = runner();
  const first = await ask('quanto espaço o runner ocupa', fake, connection);
  const again = await ask('quanto espaço o runner ocupa', fake, connection);
  assert.equal(first.text, again.text);
  const conflict = await use('session_plan', { say: 'loja no android', project: 'loja-app', environment: 'dev', platform: 'ios' }, fake);
  assert.equal(fake.channelCalls('session.plan')[0].platform, 'ios');
  assert.match(conflict.text, /Na frase vi platform android, mas o campo platform já diz outra coisa: vale o campo\./);
  const heard = await use('session_plan', { say: 'loja no android em prod', environment: undefined }, runner());
  assert.match(heard.text, /Entendi da frase: platform android; environment prod\./);
});

test('say em cada ferramenta: a frase preenche o que falta e a resposta diz o que entendeu', async () => {
  const fake = runner({ sessions: [live(LOJA, 'loja-app')] });
  const estimate = await use('cache_estimate', { say: 'quanto ocupam as dependências e o node' }, fake);
  assert.deepEqual(fake.channelCalls('cache.estimate')[0].groups.sort(), ['dependencies', 'gitCache', 'installerCaches', 'nodeRuntimes']);
  assert.match(estimate.text, /Entendi da frase: items \["dependencies","node"\]\.[\s\S]*Dependências dos projetos: 3 GB, libera 2 GB/);
  const port = await use('port_free', { say: 'libera a porta 4200' }, fake);
  assert.deepEqual(fake.channelCalls('process.stopPortOwner')[0], { port: 4200 });
  assert.match(port.text, /CONFIRMATION_REQUIRED/);
  const shot = await use('session_capture', { say: 'tira um print' }, runner({ sessions: [live(LOJA, 'loja-app')], answers: { 'session.capture': () => ({ file: '/x.png', dataUrl: 'data:image/png;base64,AA==' }) } }));
  assert.match(shot.text, /Usei a sessão .* a única em execução/);
  const named = await use('session_stop', { say: 'para a sessão do pagamentos' }, runner());
  assert.match(named.text, /pelo que você disse/);
  const variables = await use('project_variables', { say: 'quais variáveis faltam na loja em prod no android' }, runner());
  assert.match(variables.text, /API_URL: preenchida\n- TOKEN: falta/);
  assert.doesNotMatch(variables.text, /valor/i);
  const device = await use('devices_list', { say: 'quais celulares android estão conectados' }, runner({ answers: { 'devices.list': () => [] } }));
  assert.match(device.text, /\[\]/);
});

test('ações novas: cada uma usa o canal do núcleo e os parâmetros da tela', async () => {
  const fake = runner({ sessions: [live(LOJA, 'loja-app'), stopped(PARADA, 'loja-app'), stopped(PARADA_2, 'pagamentos')] });
  await use('cache_prune', { items: ['dependencies', 'copies'], confirm: CODE }, fake);
  assert.deepEqual(fake.channelCalls('cache.prune')[0], { groups: ['dependencies', 'installerCaches', 'gitCache', 'workingCopies'], confirm: CODE });
  assert.match((await use('cache_prune', {}, fake)).text, /falta items\.\n1\. Dependências dos projetos - items: "dependencies"/);
  const all = await use('session_remove', { stopped: true, confirm: CODE }, fake);
  assert.deepEqual(fake.channelCalls('session.remove')[0], { sessionIds: [PARADA, PARADA_2], confirm: CODE });
  assert.match(all.text, /Excluí 1 sessão/);
  const live1 = await use('session_remove', { sessions: [LOJA] }, fake);
  assert.match(live1.text, /Não achei a sessão parada/);
  assert.equal(fake.channelCalls('session.remove').length, 1);
  assert.match((await use('session_remove', {}, fake)).text, /Qual sessão parada excluir\?/);
  assert.match((await use('port_free', { port: 4200 }, runner({ answers: { 'process.stopPortOwner': () => ({ port: 4200, free: true }) } }))).text, /já está livre/);
  assert.match((await use('port_free', { port: 4200 }, runner({ answers: { 'process.stopPortOwner': () => ({ port: 4200, session: LOJA, message: 'A porta 4200 está ocupada pela sessão de Loja.' }) } }))).text, /session_stop session="aaaaaaaa/);
  assert.match((await use('project_add', { path: '~/projetos/x' }, fake)).text, /"id":"local.x-1".*"platforms":\["web","android"\]/);
  assert.deepEqual(fake.channelCalls('catalog.add')[0], { path: `${os.homedir()}/projetos/x` });
  await use('project_remove', { project: 'pagamentos-web', confirm: CODE }, fake);
  assert.deepEqual(fake.channelCalls('catalog.remove')[0], { id: 'pagamentos-web', confirm: CODE });
  const read = await use('contract_read', { project: 'loja', ref: 'main' }, fake);
  assert.deepEqual(fake.channelCalls('contract.read')[0], { repositoryId: 'loja-app', sourceMode: 'ref', ref: 'main' });
  assert.doesNotMatch(read.text, /"text"/);
  await use('contract_save', { project: 'loja', contract: '{"schema":1}', confirm: CODE }, fake);
  assert.deepEqual(fake.channelCalls('contract.save')[0], { repositoryId: 'loja-app', sourceMode: 'local', contract: { schema: 1 }, confirm: CODE });
  const invalid = await use('contract_save', { project: 'loja', contract: 'não é json' }, fake);
  assert.notEqual(invalid.isError, true);
  assert.match(invalid.text, /não bastou para contract_save/);
  await use('session_share', { session: LOJA, confirm: CODE }, fake);
  assert.deepEqual(fake.channelCalls('session.share')[0], { sessionId: LOJA, enabled: true, confirm: CODE });
  await use('session_share', { session: LOJA, enabled: false }, fake);
  assert.deepEqual(fake.channelCalls('session.share')[1], { sessionId: LOJA, enabled: false });
  await use('app_install_status', { operation: 'x', remove: true }, fake);
  assert.deepEqual(fake.channelCalls('install.remove'), [{ operationIds: ['x'] }]);
});

test('runner_update: confere, prepara esperando e só troca com o código da pessoa; sem versão nova diz isso', async () => {
  const idle = runner({ answers: { 'update.check': () => ({ current: '1.1.0', latest: '1.1.0', available: false }), 'update.status': () => ({ step: 'idle' }) } });
  assert.match((await use('runner_update', { action: 'apply' }, idle)).text, /já está na versão 1\.1\.0/);
  assert.equal(idle.channelCalls('update.prepare').length, 0);
  assert.match((await use('runner_update', {}, runner())).text, /Versão 1\.1\.0 disponível \(a atual é 1\.0\.0\)\.\nNovidades/);
  let polls = 0;
  const preparing = runner({ answers: { 'update.status': () => (++polls < 2 ? { step: 'idle' } : polls < 4 ? { step: 'download', version: '1.1.0' } : { step: 'ready', version: '1.1.0' }) } });
  const first = await use('runner_update', { action: 'apply' }, preparing);
  assert.deepEqual(preparing.channelCalls('update.prepare'), [{ version: '1.1.0' }]);
  assert.equal(first.isError, true);
  assert.match(first.text, /CONFIRMATION_REQUIRED/);
  const done = await use('runner_update', { action: 'apply', confirm: CODE }, preparing);
  assert.deepEqual(preparing.channelCalls('update.apply')[1], { confirm: CODE });
  assert.match(done.text, /Atualizando para a versão 1\.1\.0/);
  const slow = runner({ answers: { 'update.status': () => ({ step: 'build' }) } });
  assert.match((await use('runner_update', { action: 'prepare', waitSeconds: 0 }, slow)).text, /ainda está sendo preparada \(etapa build\)/);
  const failed = runner({ answers: { 'update.status': () => ({ step: 'failed', code: 'UPDATE_BUILD_FAILED' }) } });
  assert.match((await use('runner_update', { action: 'prepare' }, failed)).text, /UPDATE_BUILD_FAILED/);
});

test('o núcleo aceita os canais novos do agente com o código da aprovação e recusa o resto', () => {
  for (const channel of ['install.remove', 'cache.estimate', 'cache.prune', 'session.remove', 'session.share', 'process.stopPortOwner', 'catalog.add', 'catalog.remove', 'contract.read', 'contract.save', 'secrets.status', 'update.check', 'update.prepare', 'update.apply', 'update.status'])
    assert.ok(agentChannels.has(channel), channel);
  for (const channel of ['secrets.set', 'secrets.reveal', 'secrets.importEnv', 'secrets.exportEnv', 'settings.set', 'settings.get', 'agents.grant', 'agents.connect', 'agents.access', 'inspector.pick', 'device.approve'])
    assert.equal(agentChannels.has(channel), false, `${channel} fica com a pessoa`);
  assert.ok(agentChannels.size >= channels.filter(channel => agentChannels.has(channel)).length);
  const code = '11111111-2222-3333-4444-555555555555';
  assert.equal(agentValidators['cache.prune']({ groups: ['sessions'], confirm: code }), true);
  assert.equal(agentValidators['cache.prune']({ groups: ['sessions'], confirm: 'x' }), false);
  assert.equal(agentValidators['cache.prune']({ groups: ['nada'] }), false);
  assert.equal(agentValidators['session.remove']({ sessionIds: [LOJA], confirm: code }), true);
  assert.equal(agentValidators['catalog.remove']({ id: 'x', confirm: code }), true);
  assert.equal(agentValidators['contract.save']({ repositoryId: 'x', sourceMode: 'local', contract: {}, confirm: code }), true);
  assert.equal(agentValidators['process.stopPortOwner']({ port: 4200, confirm: code }), true);
  assert.equal(agentValidators['process.stopPortOwner']({ port: 4200, pid: 5 }), false);
  assert.equal(agentValidators['session.share']({ sessionId: LOJA, enabled: true, confirm: code }), true);
  assert.equal(agentValidators['update.apply']({ confirm: code }), true);
  assert.equal(agentValidators['update.apply']({ extra: 1 }), false);
});

const NEW_TOOLS = ['runner_ask', 'cache_estimate', 'cache_prune', 'session_remove', 'port_free', 'project_add', 'project_remove', 'contract_read', 'contract_save', 'runner_update', 'session_share', 'project_variables'];

test('anotações e esquemas das ferramentas novas: confirmação nas que apagam, leitura nas que só leem, say em todas', () => {
  const byName = Object.fromEntries(tools.map(tool => [tool.name, tool]));
  for (const name of ['cache_prune', 'session_remove', 'port_free', 'project_remove', 'contract_save', 'runner_ask']) {
    assert.equal(byName[name].annotations.destructiveHint, true, name);
    assert.ok('confirm' in byName[name].inputSchema.properties, name);
  }
  for (const name of ['cache_estimate', 'code_find', 'contract_read', 'project_variables']) assert.deepEqual([byName[name].annotations.readOnlyHint, byName[name].annotations.destructiveHint], [true, false], name);
  for (const tool of tools) {
    assert.ok('say' in tool.inputSchema.properties, tool.name);
    assert.ok(tool.description.length > 40, tool.name);
    if (NEW_TOOLS.includes(tool.name)) for (const [field, schema] of Object.entries(tool.inputSchema.properties)) assert.ok(schema.description || schema.enum || schema.anyOf || schema.type === 'object' || schema.type === 'integer', `${tool.name}.${field}`);
    assert.equal(tool.inputSchema.additionalProperties, false, tool.name);
  }
  assert.deepEqual(byName.cache_prune.inputSchema.properties.items.items.enum.includes('old'), true);
  assert.equal(JSON.stringify(byName.project_variables.inputSchema).includes('value'), false);
});

test('pergunta de escolha volta como texto limpo: opções numeradas, valor a reenviar e orientação ao agente', async () => {
  const fake = runner();
  const reply = await use('session_stop', {}, fake);
  const lines = reply.text.split('\n');
  assert.match(lines[0], /mais de uma sessão em execução/);
  assert.ok(!lines[0].includes(LOJA), 'a pergunta não repete a lista');
  assert.equal(lines[1], `1. Loja Móvel web - session: ${JSON.stringify(LOJA)}`);
  assert.equal(lines[2], `2. Pagamentos web - session: ${JSON.stringify(PAGAMENTOS)}`);
  assert.match(lines[3], /Pergunte à pessoa com a sua ferramenta de pergunta e chame de novo/);
  assert.doesNotMatch(reply.text, /Claude/);
  assert.equal(fake.channelCalls('session.stop').length, 0);
});

test('o servidor não abre formulário no cliente, mesmo que ele declare elicitation', async () => {
  const input = new PassThrough(), output = new PassThrough();
  const lines = [];
  output.on('data', chunk => lines.push(...String(chunk).split('\n').filter(Boolean).map(line => JSON.parse(line))));
  const serving = serveMcp({ input, output, call: runner().call });
  const send = message => input.write(`${JSON.stringify(message)}\n`);
  const waitFor = async match => { for (let turn = 0; turn < 200 && !lines.some(match); turn += 1) await new Promise(resolve => setTimeout(resolve, 5)); return lines.find(match); };
  send(rpc('initialize', { protocolVersion: '2025-06-18', capabilities: { elicitation: {} }, clientInfo: { name: 't', version: '1' } }, 1));
  await waitFor(line => line.id === 1);
  send(rpc('tools/call', { name: 'session_stop', arguments: {} }, 2));
  const final = await waitFor(line => line.id === 2);
  assert.match(final.result.content[0].text, /1\. Loja Móvel web - session: /);
  assert.equal(lines.some(line => line.method === 'elicitation/create'), false);
  input.end();
  await serving;
});

test('session_link pelo pedido informal: o projeto ligado sai das palavras e a sessão que o usa é a única com ligação', async () => {
  const sessions = [{ ...live(LOJA, 'loja-app'), links: [{ repositoryId: 'pagamentos' }] }, live(PAGAMENTOS, 'pagamentos')];
  const fake = runner({ sessions, answers: { 'session.relink': () => ({ links: [{ repositoryId: 'pagamentos', source: 'published' }] }) } });
  const reply = await ask('usa o publicado do pagamentos', fake);
  assert.deepEqual(fake.channelCalls('session.relink'), [{ sessionId: LOJA, repositoryId: 'pagamentos', source: 'published' }]);
  assert.match(reply.text, /o app agora usa o endereço publicado/);
});

const options2 = (stages, variants = [], names = {}) => ({ platforms: { web: {}, android: {} }, stages, variants, contract: { names: { environments: {}, variants: names } } });
const pixels = [{ id: 'avd:Pixel_7', name: 'Pixel 7', state: 'BOOTABLE' }, { id: 'avd:Pixel_7_Pro', name: 'Pixel 7 Pro', state: 'BOOTABLE' }, { id: 'emulator-5554', name: 'Pixel 6', state: 'ATTACHED' }];

test('revisão 1: ambiente dito que não casa ou casa vários pergunta, e nunca inicia o de desenvolvimento em silêncio', async () => {
  for (const say of ['roda a loja no web em hml', 'roda a loja no web em prod']) {
    const fake = runner({ answers: { 'session.options': () => options2({ dev: {}, homolog: {} }) } });
    const reply = await use('session_run', { say }, fake);
    assert.match(reply.text, /não é um ambiente do projeto\. Em qual ambiente\?\n1\. dev - environment: "dev"\n2\. homolog - environment: "homolog"/, say);
    assert.equal(fake.channelCalls('session.plan').length, 0, say);
  }
  const many = runner({ answers: { 'session.options': () => options2({ 'prod-a': {}, 'prod-b': {} }) } });
  assert.match((await use('session_run', { say: 'roda a loja no web em prod' }, many)).text, /combina com mais de um ambiente/);
  assert.equal(many.channelCalls('session.plan').length, 0);
  const clear = runner({ answers: { 'session.options': () => options2({ dev: {}, homolog: {} }) } });
  await use('session_run', { say: 'roda a loja no web em homolog' }, clear);
  assert.equal(clear.channelCalls('session.plan')[0].stage, 'homolog');
});

test('revisão 2 e 3: a loja com variante e projeto ligado ache a loja pelo termo principal e a variante dita', async () => {
  const fake = runner({ answers: { 'session.options': () => options2({ dev: {} }, ['marcax', 'marcay'], { marcax: 'Marca X', marcay: 'Marca Y' }) } });
  const reply = await use('session_run', { say: 'roda a loja marcax com pagamentos ligado no web' }, fake);
  const intent = fake.channelCalls('session.plan')[0];
  assert.deepEqual([intent.repositoryId, intent.variant, intent.links], ['loja-app', 'marcax', [{ repositoryId: 'pagamentos', sourceMode: 'local' }]]);
  assert.match(reply.text, /variante marcax \(Marca X\)/);
});

test('revisão 4: resolver o aparelho nunca liga nada, e o apagar acha o aparelho pelo nome dito, não pelo tipo', async () => {
  const fake = runner({ answers: { 'devices.list': () => pixels, 'devices.delete': () => ({ deleted: true }), 'devices.boot': () => ({ id: 'emulator-5556' }) } });
  await ask('apaga o emulador android Pixel_7', fake);
  assert.deepEqual(fake.channelCalls('devices.delete'), [{ platform: 'android', device: 'avd:Pixel_7' }]);
  const pro = runner({ answers: { 'devices.list': () => pixels, 'devices.delete': () => ({ deleted: true }) } });
  await ask('apaga o emulador android pixel 7 pro', pro);
  assert.deepEqual(pro.channelCalls('devices.delete'), [{ platform: 'android', device: 'avd:Pixel_7_Pro' }]);
  const unnamed = runner({ answers: { 'devices.list': () => pixels, 'devices.delete': () => ({ deleted: true }) } });
  const question = await ask('apaga o emulador android', unnamed);
  assert.match(question.text, /Em qual aparelho\?\n1\. Pixel 7 - device: "avd:Pixel_7"/);
  assert.equal(unnamed.channelCalls('devices.delete').length, 0);
  const planned = runner({ answers: { 'devices.list': () => [pixels[0]], 'devices.boot': () => ({ id: 'emulator-5556' }) } });
  await use('session_plan', { project: 'loja-app', environment: 'dev', platform: 'android', device: 'emulador' }, planned);
  assert.equal(planned.channelCalls('devices.boot').length, 0, 'entender o nome não liga o emulador');
  assert.equal(planned.channelCalls('session.plan')[0].device, 'avd:Pixel_7');
});

test('revisão 5: nome que não casa com clareza pergunta, em vez de escolher o parecido', async () => {
  const device = runner({ answers: { 'devices.list': () => [pixels[0]] } });
  const reply = await use('session_plan', { project: 'loja-app', environment: 'dev', platform: 'android', device: 'pixel 8' }, device);
  assert.match(reply.text, /Aparelho "pixel 8" não existe\. Opções: avd:Pixel_7/);
  assert.equal(device.channelCalls('session.plan').length, 0);
  const variant = runner({ answers: { 'session.options': () => options2({ dev: {} }, ['azul', 'verde']) } });
  assert.match((await use('session_run', { project: 'loja-app', platform: 'web', variant: 'azul claro' }, variant)).text, /Variante "azul claro" não existe/);
  const linked = runner();
  assert.match((await use('session_run', { project: 'loja-app', platform: 'web', linkTo: [{ project: 'pagamentos novo' }] }, linked)).text, /Não achei o projeto "pagamentos novo"/);
  assert.equal(linked.channelCalls('session.plan').length, 0);
  const stopping = runner({ sessions: [live(LOJA, 'loja-app'), live(PAGAMENTOS, 'pagamentos')] });
  const guess = await use('session_stop', { session: 'sessão da conta corrente' }, stopping);
  assert.match(guess.text, /Não achei a sessão "sessão da conta corrente"/);
  assert.equal(stopping.channelCalls('session.stop').length, 0);
});

test('"limpa tudo" vale para o que este computador tem: fora do Mac, sem a categoria do iPhone, limpa em vez de perguntar', async () => {
  const tool = tools.find(item => item.name === 'cache_prune'), { items } = tool.inputSchema.properties;
  const offered = ['dependencies', 'node', 'android', 'records', 'copies', 'old'];
  const elsewhere = { ...tool, inputSchema: { ...tool.inputSchema, properties: { ...tool.inputSchema.properties, items: { ...items, items: { enum: offered } } } } };
  assert.deepEqual((await prepare(elsewhere, { say: 'limpa tudo' }, async () => null)).args.items, offered);
  assert.match((await prepare(elsewhere, { say: 'limpa o iphone' }, async () => null)).reply, /falta items/);
});

test('revisão 6: lista de categorias vazia é falta, e tudo só quando a pessoa diz tudo', async () => {
  const fake = runner();
  const empty = await use('cache_prune', { items: [] }, fake);
  assert.match(empty.text, /falta items\.\n1\. Dependências dos projetos - items: "dependencies"/);
  assert.equal(fake.channelCalls('cache.prune').length, 0);
  assert.deepEqual(hear('cache_prune', 'limpa tudo').fields.items.sort(), ['android', 'copies', 'dependencies', 'iphone', 'node', 'old', 'records']);
  assert.deepEqual((await use('cache_prune', { items: [] }, fake)).isError, undefined);
  const all = runner();
  await ask('limpa tudo', all);
  assert.ok(all.channelCalls('cache.prune')[0].groups.includes('androidSdk'));
  assert.equal(JSON.stringify((await handleMessage(rpc('tools/list'), async () => null, '')).result.tools.find(tool => tool.name === 'cache_prune').inputSchema.properties.items.minItems), '1');
});

test('revisão 8: runner_update com a versão já em preparo só espera, e o núcleo reconhece o mesmo preparo', async () => {
  const busy = runner({ answers: { 'update.status': () => ({ step: 'build', version: '1.1.0' }) } });
  const reply = await use('runner_update', { action: 'apply', waitSeconds: 0 }, busy);
  assert.equal(busy.channelCalls('update.prepare').length, 0);
  assert.match(reply.text, /ainda está sendo preparada \(etapa build\)/);
  const failed = runner({ answers: { 'update.status': () => ({ step: 'failed', version: '1.1.0', code: 'UPDATE_BUILD_FAILED' }) } });
  await use('runner_update', { action: 'prepare', waitSeconds: 0 }, failed).catch(() => {});
  assert.equal(failed.channelCalls('update.prepare').length, 1, 'depois de uma falha, preparar de novo é permitido');
  assert.equal(preparingNow({ version: '1.1.0', step: 'build' }, '1.1.0'), true);
  assert.equal(preparingNow({ version: '1.1.0', step: 'starting' }, '1.1.0'), true);
  for (const step of ['idle', 'ready', 'failed', 'applied']) assert.equal(preparingNow({ version: '1.1.0', step }, '1.1.0'), false, step);
  assert.equal(preparingNow({ version: '1.0.0', step: 'build' }, '1.1.0'), false);
});

test('revisão 10: "para a loja" para a sessão da loja, ou pergunta qual quando há várias', async () => {
  const fake = runner({ sessions: [live(LOJA, 'loja-app'), live(PAGAMENTOS, 'pagamentos')] });
  assert.deepEqual(route('para a loja', { projectWords: new Set(['loja']) }), { tool: 'session_stop' });
  await ask('para a loja', fake);
  assert.deepEqual(fake.channelCalls('session.stop'), [{ sessionId: LOJA }]);
  const two = runner({ sessions: [live(LOJA, 'loja-app'), { ...live('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'loja-app'), platform: 'android' }] });
  const which = await ask('para a loja', two);
  assert.match(which.text, /mais de uma sessão em execução/);
  assert.equal(two.channelCalls('session.stop').length, 0);
});

test('revisão 14 e 15: toque longo não vira toque, inserir não vira navegar, e número fora da faixa de um identificador pergunta', async () => {
  const act = runner({ sessions: [live(LOJA, 'loja-app')], answers: { 'device.act': () => ({ resumo: 'ok', obs: 1 }) } });
  await use('device_act', { session: LOJA, action: 'toque longo', ref: 'e1' }, act);
  assert.equal(act.channelCalls('device.act')[0].action, 'long_press');
  const wrong = await use('device_act', { session: LOJA, action: 'inserir', ref: 'e1' }, act);
  assert.match(wrong.text, /falta acertar: action: "inserir"/);
  assert.equal(act.channelCalls('device.act').length, 1);
  const port = runner();
  const bad = await use('port_free', { port: 99999 }, port);
  assert.match(bad.text, /port: "99999" \(precisa estar entre 1 e 65535\)/);
  assert.equal(port.channelCalls('process.stopPortOwner').length, 0);
  const wait = runner({ sessions: [live(LOJA, 'loja-app')], answers: { 'device.wait': () => ({ ok: true }) } });
  await use('device_wait', { session: LOJA, for: { text: 'oi' }, timeoutMs: 999999 }, wait);
  assert.equal(wait.channelCalls('device.wait')[0].timeoutMs, 60000, 'duração fora da faixa é trazida para a faixa');
});

test('revisão 17: sessão que o núcleo não acha é citada pelo termo que a pessoa deu', async () => {
  const gone = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
  const fake = runner({ answers: { 'session.stop': () => { throw Object.assign(new Error(), { code: 'SESSION_NOT_FOUND' }); } } });
  const reply = await use('session_stop', { session: gone }, fake);
  assert.match(reply.text, new RegExp(`Não achei a sessão "${gone}"`));
  assert.doesNotMatch(reply.text, /sessão informada/);
});

test('revisão 18: a porta do próprio Runner, do adb e do emulador nunca é liberada pelo agente', () => {
  assert.equal(protectedPortOwner(4200, { pid: process.pid, name: 'node' }), true);
  assert.equal(protectedPortOwner(4200, { pid: process.ppid, name: 'node' }), true);
  assert.equal(protectedPortOwner(5037, { pid: 99999, name: 'node' }), true);
  assert.equal(protectedPortOwner(5554, { pid: 99999, name: 'node' }), true);
  assert.equal(protectedPortOwner(5585, { pid: 99999, name: 'node' }), true);
  assert.equal(protectedPortOwner(9000, { pid: 99999, name: 'adb' }), true);
  assert.equal(protectedPortOwner(9000, { pid: 99999, name: 'qemu-system-aarch64' }), true);
  assert.equal(protectedPortOwner(9000, { pid: 99999, name: 'Electron' }), true);
  assert.equal(protectedPortOwner(4200, { pid: 99999, name: 'node' }), false);
  assert.equal(protectedPortOwner(5586, { pid: 99999, name: 'node' }), false);
});

test('pedidos informais de estado, tempo, id e apk vão para a ferramenta certa, e "continua esperando" não mexe no depurador', async () => {
  const { route, hear } = await import('../../../../../src/contexts/sessions/domain/plan/intents.mjs');
  for (const [said, tool] of [['continua esperando', 'sessions_list'], ['o app está pronto?', 'sessions_list'], ['a sessão caiu?', 'sessions_list'],
    ['mostra a requisição 0mxqh2k9a-3c', 'session_request'], ['quanto tempo o app levou pra abrir', 'session_logs'], ['pega o apk', 'session_artifact'],
    ['versão do runner', 'runner_status'], ['continua a execução', 'inspector_sources']]) assert.deepEqual(route(said), { tool }, said);
  assert.notDeepEqual(route('limpa os logs'), { tool: 'session_logs' });
  assert.deepEqual(hear('session_request', 'mostra a requisição 0mxqh2k9a-3c').fields, { id: '0mxqh2k9a-3c' });
  assert.deepEqual(hear('session_logs', 'quanto tempo levou').fields, { search: 'levou', channel: ['runner'] });
  assert.deepEqual(hear('session_logs', 'mostra os erros').fields, {});
});

test('no espelhamento, capturar e gravar nunca viram tirar o celular da tela', () => {
  for (const [said, action] of [['espelha o iphone', 'show'], ['tira um print do espelhamento', 'capture'], ['encerra a gravação do espelhamento', 'record_stop'], ['para de gravar o espelhamento', 'record_stop'],
    ['para a gravação do espelhamento', 'record_stop'], ['grava o espelhamento para o ticket', 'record_start'], ['começa a gravar o espelhamento', 'record_start'], ['tira o android do espelhamento', 'hide'],
    ['para o espelhamento', 'hide'], ['fecha o espelhamento', 'hide'], ['espelha o android para a reunião', 'show'], ['quais celulares dá para espelhar', 'list']]) assert.equal(hear('phone_mirror', said).fields.action, action, said);
});

test('pergunta sobre branches não vira nome de branch; branch dita continua entendida', () => {
  for (const said of ['quais branches tem na loja', 'qual branch está na pasta da loja', 'show branches of store', 'lista a branch atual']) assert.equal(slotsOf(said).ref, undefined, said);
  for (const [said, ref] of [['branch develop da loja', 'develop'], ['as opções da branch feature/login', 'feature/login']]) assert.equal(slotsOf(said).ref, ref, said);
});

test('celular que não aparece: a pessoa fala do jeito dela e a resposta traz o próximo passo, pelo ponto em que o celular está', async () => {
  for (const said of ['meu celular android não aparece na lista, por que?', 'o iphone não tá aparecendo', 'não reconhece o celular', 'como pareio o telefone android']) assert.deepEqual([route(said).tool, hear('phone_mirror', said).slots.action ?? hear('phone_mirror', said).fields.action], ['phone_mirror', 'list'], said);
  assert.notEqual(route('o botão Entrar não aparece na tela').tool, 'phone_mirror');
  const mirror = tools.find(tool => tool.name === 'phone_mirror');
  const answer = async (step, phones = []) => JSON.stringify(await mirror.run({}, async channel => channel === 'mirror.phones' ? { limit: 2, phones } : { step }));
  assert.match(await answer('none'), /Na primeira vez, o celular precisa liberar este computador/);
  assert.match(await answer('allow'), /ainda não liberou/);
  assert.match(await answer('code'), /Sempre permitir/);
  assert.match(await answer('blocked'), /não consegue falar com ele/);
  assert.doesNotMatch(await answer('none', [{ platform: 'android' }]), /androidMissing/);
});
