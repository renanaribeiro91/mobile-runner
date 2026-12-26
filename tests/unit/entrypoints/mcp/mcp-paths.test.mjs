import test from 'node:test';
import assert from 'node:assert/strict';
import { handleMessage, tools } from '../../../../src/mcp.mjs';
import { prepare } from '../../../../src/entrypoints/mcp/request/prepare/prepare.mjs';
import { interpretRun } from '../../../../src/shared/domain/sessions/words/run-words.mjs';
import { bestMatch, resolveTerm } from '../../../../src/shared/domain/values/choice/resolution.mjs';

const catalog = [
  { id: 'loja-app', checkoutPath: '/w/mob-loja', manifest: { displayName: 'Loja Móvel' } },
  { id: 'pagamentos', checkoutPath: '/w/fed-pagamentos', manifest: { displayName: 'Pagamentos' } },
  { id: 'pagamentos-web', checkoutPath: '/w/pagamentos-web', manifest: { displayName: 'Pagamentos Web' } },
];
const options = { platforms: { web: {}, android: {} }, stages: { dev: {}, prod: {} }, variants: ['azul', 'verde'], contract: { names: { environments: { dev: 'Desenvolvimento', prod: 'Produção' }, variants: { azul: 'Loja Azul', verde: 'Loja Verde' } } } };
const A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const live = (id, repositoryId) => ({ id, repositoryId, platform: 'web', state: 'APP_READY', serverUrl: 'http://localhost:4200', readiness: 'HTTP_READY' });

/** A fake Runner; `sessions` are the ones running. Every channel a tool may use answers something plausible. */
function runner(sessions = []) {
  const seen = [];
  const answers = {
    'catalog.list': () => catalog, 'session.list': () => sessions, 'session.options': () => options, 'session.linkable': () => [], 'git.branches': () => ({ branches: [], tags: [], current: 'main' }),
    'session.plan': () => ({ status: 'READY', planDigest: 'd'.repeat(64), items: [] }), 'session.start': () => ({ id: A, state: 'STARTING' }), 'devices.list': () => [], 'devices.nearby': () => ({ step: 'none' }), 'mirror.phones': () => ({ limit: 2, phones: [] }), 'mirror.control': () => ({ showing: [] }), 'doctor.run': () => ({ prerequisites: [] }), 'install.list': () => ({ operations: [] }),
    'cache.estimate': () => ({ groups: {} }), 'cache.prune': () => ({ bytesFreed: 0, failed: [] }), 'session.remove': () => ({ removed: [], kept: [] }), 'process.stopPortOwner': () => ({ free: true }), 'catalog.add': () => ({ id: 'novo', manifest: {} }), 'catalog.remove': () => ({ removed: true }),
    'contract.read': () => ({ present: false }), 'contract.save': () => ({ file: '.mobile-runner.json', branch: 'main' }), 'secrets.status': () => ({ fields: [] }), 'update.check': () => ({ current: '1.0.0', latest: '1.0.0', available: false }), 'update.status': () => ({ step: 'idle' }), 'install.remove': () => ({ removed: [] }), 'session.share': () => ({ enabled: false }),
    'logs.query': () => [], 'logs.summary': () => ({ total: 0, byChannel: {}, bySeverity: {}, consoleErrors: [], failedRequests: [], navigations: { count: 0 } }), 'device.capabilities': () => ({ platform: 'web', state: 'ready', ops: {} }),
    'device.observe': () => ({ text: 'obs 1', obs: 1 }), 'session.stop': () => ({ stopped: true }), 'inspector.performance': () => ({}), 'session.verify': () => ({}), 'session.rerun': () => ({}), 'session.evidence': () => 'ok', 'device.act': () => ({ resumo: 'Toquei', obs: 2 }),
  };
  const call = async (channel, payload) => { seen.push([channel, payload]); if (!answers[channel]) throw Object.assign(new Error(), { code: 'RUNNER_IO_FAILURE' }); return answers[channel](payload); };
  return { call, seen };
}
const ask = async (name, args, fake = runner()) => {
  const response = await handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, fake.call, '1');
  return { ...response.result, text: response.result.content.filter(item => item.type === 'text').map(item => item.text).join('\n'), seen: fake.seen };
};

const paths = [
  ['o pedido da pessoa em say, sem projeto nem plataforma', 'session_run', { say: 'roda o app no android' }, /Qual projeto\?\n1\. Loja Móvel - project: "loja-app"\n2\. Pagamentos - project: "pagamentos"/],
  ['iphone físico sem projeto', 'session_run', { say: 'abre no iphone físico' }, /Qual projeto\?\n1\./],
  ['palavra de projeto desconhecida', 'session_run', { say: 'sobe o carrinho no android' }, /Não achei o projeto "carrinho"\. Qual deles\?\n1\. Loja Móvel/],
  ['dois projetos combinam', 'session_run', { project: 'pag', platform: 'web' }, /"pag" combina com mais de um projeto\. Qual deles\?\n1\. Pagamentos - project: "pagamentos"\n2\. Pagamentos Web/],
  ['projeto e ligado no say, sem plataforma: guarda o entendido e pede só a plataforma', 'session_run', { say: 'sobe a loja com pagamentos ligado na branch feature/x' }, /Entendi: projeto loja-app \(Loja Móvel\)\. Em qual plataforma\?\n1\. web - platform: "web"\n2\. android/],
  ['plataforma e ligado no say, várias variantes: pergunta só a variante', 'session_run', { say: 'loja com pagamentos ligado no navegador, dev' }, /ligado a pagamentos \(Pagamentos\) \(pasta dele\)\. Qual variante do app\?\n1\. Loja Azul - variant: "azul"\n2\. Loja Verde/],
  ['"web, prod" sem projeto', 'session_run', { say: 'web, prod' }, /Qual projeto\?\n1\./],
  ['chamada vazia', 'session_run', {}, /Qual projeto\?\n1\./],
  ['campo em português e valor "navegador"', 'session_run', { projeto: 'loja', plataforma: 'navegador', ambiente: 'dev', variante: 'azul', waitSeconds: '0' }, /Escolhas: projeto loja-app.*plataforma web.*ambiente dev/s],
  ['waitSeconds como texto', 'session_run', { project: 'loja', platform: 'web', environment: 'dev', variant: 'verde', waitSeconds: '0' }, /Sessão aaaaaaaa.*pronta/s, runner([live(A, 'loja-app')])],
  ['linkTo como texto simples', 'session_run', { project: 'loja', platform: 'web', environment: 'dev', variant: 'azul', linkTo: 'pagamentos', waitSeconds: 0 }, /ligado a pagamentos \(Pagamentos\)/],
  ['nome de projeto em project_options', 'project_options', { project: 'Loja Móvel' }, /"environments"/],
  ['projeto em português no plano e linkTo como lista de textos', 'session_plan', { projeto: 'loja', ambiente: 'dev', plataforma: 'android', ligados: ['pagamentos'] }, /"status":"READY"/],
  ['plano sem campos', 'session_plan', {}, /falta project; falta environment; falta platform/],
  ['campo que não existe vira pergunta e nada roda', 'session_plan', { project: 'loja', environment: 'dev', platform: 'web', cor: 'azul' }, /o campo "cor" não existe aqui/],
  ['valor fora das opções', 'session_plan', { project: 'loja', environment: 'dev', platform: 'windows' }, /platform: "windows" \(opções: web, android, ios\)/],
  ['sem sessão rodando', 'device_observe', {}, /Não há sessão em execução/],
  ['uma sessão rodando, sem informar qual', 'device_observe', {}, /Usei a sessão aaaaaaaa.*Loja Móvel.*a única em execução.*obs 1/s, runner([live(A, 'loja-app')])],
  ['duas sessões rodando, sem informar qual', 'device_observe', {}, /Há mais de uma sessão em execução\. Qual delas\?\n1\. Loja Móvel web - session: "aaaaaaaa.*\n2\. Pagamentos web/, runner([live(A, 'loja-app'), live(B, 'pagamentos')])],
  ['sessão pelo nome do projeto', 'session_logs', { session: 'pagamentos' }, /Sem eventos/, runner([live(A, 'loja-app'), live(B, 'pagamentos')])],
  ['sessão pelo começo do id', 'session_summary', { session: 'bbbbbbbb' }, /Sessão bbbbbbbb/, runner([live(A, 'loja-app'), live(B, 'pagamentos')])],
  ['sessão que não existe', 'session_stop', { session: 'xyz' }, /Não achei a sessão "xyz"/, runner([live(A, 'loja-app')])],
  ['id de sessão em português e texto no lugar de número', 'session_logs', { sessao: 'loja', limit: '10' }, /Sem eventos/, runner([live(A, 'loja-app')])],
  ['booleano em texto', 'inspector_performance', { gc: 'sim' }, /\{\}/, runner([live(A, 'loja-app')])],
  ['kind e say ausentes no ambiente do aparelho', 'device_environment', {}, /falta say \(o pedido em palavras\) ou kind e op/, runner([live(A, 'loja-app')])],
  ['ação em palavras comuns', 'device_act', { action: 'clique', ref: 'e1' }, /./, runner([live(A, 'loja-app')])],
  ['aparelho sem plataforma', 'devices_list', {}, /Em qual plataforma\?\n1\. android - platform: "android"\n2\. ios/],
  ['plataforma em palavras', 'devices_list', { platform: 'iphone' }, /\[\]/],
  ['instalar sem nada', 'app_install', {}, /Campos:/],
  ['cancelar sem dizer qual instalação', 'app_install_status', { cancel: true }, /Campos:/],
  ['inspetor sem ação', 'inspector_sources', {}, /Campos:/, runner([live(A, 'loja-app')])],
];
for (const [title, name, args, expected, fake] of paths) {
  test(`caminho do usuário: ${title}`, async () => {
    const reply = await ask(name, args, fake ?? runner());
    assert.notEqual(reply.isError, true, reply.text);
    assert.match(reply.text, expected);
  });
}

test('o pedido completo do dono vira sessão com o projeto ligado pela pasta dele; a pergunta de variante é respondida só com a variante', async () => {
  const fake = runner();
  const first = await ask('session_run', { say: 'loja com pagamentos ligado, live reload', platform: 'web', environment: 'dev', waitSeconds: 0 }, fake);
  assert.match(first.text, /Qual variante do app\?/);
  assert.equal(fake.seen.some(([channel]) => channel === 'session.start'), false);
  const second = await ask('session_run', { say: 'loja com pagamentos ligado, live reload', platform: 'web', environment: 'dev', variant: 'azul', waitSeconds: 0 }, fake);
  assert.match(second.text, /ligado a pagamentos \(Pagamentos\) \(pasta dele\)/);
  const intent = fake.seen.find(([channel]) => channel === 'session.start')[1].intent;
  assert.deepEqual([intent.repositoryId, intent.variant, intent.sourceMode, intent.links], ['loja-app', 'azul', 'local', [{ repositoryId: 'pagamentos', sourceMode: 'local' }]]);
});

test('nenhuma ferramenta devolve erro por causa da forma do pedido: vazio, campo desconhecido, tipo errado', async () => {
  for (const tool of tools) {
    for (const args of [{}, { foo: 1 }, { session: 7, project: ['x'], platform: 3 }, { session: 'nada', say: 'qualquer coisa' }]) {
      const reply = await ask(tool.name, args, runner([live(A, 'loja-app'), live(B, 'pagamentos')]));
      assert.notEqual(reply.isError, true, `${tool.name} ${JSON.stringify(args)}: ${reply.text}`);
    }
  }
});

test('interpretRun: projeto, ligados, plataforma, aparelho, ref e ambiente nas palavras da pessoa', () => {
  assert.deepEqual(interpretRun('mob-loja carrinho com pagamentos ligado, live reload'), { linkTo: [{ project: 'pagamentos' }], linkCue: true, rest: ['mob', 'loja', 'carrinho'], project: 'mob loja carrinho' });
  const full = interpretRun('sobe a loja com pagamentos e carrinho ligados na branch feature/x no iphone físico em hml');
  assert.deepEqual([full.project, full.linkTo.map(item => item.project), full.ref, full.platform, full.device, full.environment], ['loja', ['pagamentos', 'carrinho'], 'feature/x', 'ios', 'físico', 'hml']);
  assert.deepEqual([interpretRun('abre no emulador android').device, interpretRun('abre no simulador').platform, interpretRun('roda no chrome').platform], ['emulador', 'ios', 'web']);
  assert.equal(interpretRun('loja local').project, 'loja');
});

test('resolução: id, nome, palavras, trecho e a melhor combinação de uma frase', () => {
  const items = [{ id: 'loja-app', name: 'Loja Móvel', folder: 'mob-loja' }, { id: 'pagamentos', name: 'Pagamentos' }, { id: 'pagamentos-web', name: 'Pagamentos Web' }];
  assert.equal(resolveTerm('loja movel', items).item.id, 'loja-app');
  assert.equal(resolveTerm('pagamentos', items).item.id, 'pagamentos');
  assert.equal(resolveTerm('pag', items).many.length, 2);
  assert.ok(resolveTerm('xyz', items).none);
  assert.equal(bestMatch('quero a loja funcionando', items).id, 'loja-app');
  assert.equal(bestMatch('o app de pagamentos', items), null);
});

test('sem nada em execução, ler usa a última sessão encerrada e diz isso; agir sobre uma encerrada ainda pergunta qual', async () => {
  const ended = (id, createdAt) => ({ ...live(id, 'loja-app'), state: 'STOPPED', createdAt });
  const tool = name => tools.find(item => item.name === name);
  const call = async channel => channel === 'session.list' ? [ended(A, '2026-12-01T10:00:00.000Z'), ended(B, '2026-12-02T10:00:00.000Z')] : [];
  const read = await prepare(tool('session_logs'), {}, call);
  assert.equal(read.args.session, B);
  assert.match(read.notes.join(), /Nada está em execução: usei a última sessão/);
  assert.match(JSON.stringify(await prepare(tool('session_rerun'), {}, call)), /Mais de uma sessão serve\. Qual delas/);
});

test('code_find não pergunta por sessão: usa a que está rodando, e sem ela procura em todos os projetos', async () => {
  const tool = tools.find(item => item.name === 'code_find');
  const sessions = list => async channel => channel === 'session.list' ? list : [];
  assert.equal((await prepare(tool, { terms: ['Entrar'] }, sessions([live(A, 'loja-app')]))).args.session, A);
  for (const list of [[], [live(A, 'loja-app'), live(B, 'pagamentos')]]) assert.equal((await prepare(tool, { terms: ['Entrar'] }, sessions(list))).args.session, undefined);
});
