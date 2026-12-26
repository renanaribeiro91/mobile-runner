import test from 'node:test';
import assert from 'node:assert/strict';
import { handleMessage, tools } from '../../../../src/mcp.mjs';
import { runSession } from '../../../../src/entrypoints/mcp/run/start/run-session.mjs';

const rpc = (method, params, id = 1) => ({ jsonrpc: '2.0', id, method, params });
const catalog = [{ id: 'loja-app', manifest: { displayName: 'Loja Móvel' } }, { id: 'pagamentos', manifest: { displayName: 'Pagamentos' } }, { id: 'pagamentos-web', manifest: { displayName: 'Pagamentos Web' } }];
const options = { platforms: { web: {}, android: {}, ios: {} }, stages: { dev: {}, hml: {} }, contract: { names: { environments: { dev: 'Desenvolvimento', hml: 'Homologação' } } } };
const iphone = { id: 'ios-physical:AAAA', name: 'iPhone de Ana (USB)', state: 'ATTACHED', physical: true };
const simulator = { id: '11111111-1111-1111-1111-111111111111', name: 'iPhone 15 (iOS 17)', state: 'ATTACHED' };
const bootable = { id: '22222222-2222-2222-2222-222222222222', name: 'iPhone 14 (iOS 17)', state: 'BOOTABLE' };
const ready = { id: 's1', state: 'APP_READY', platform: 'web', serverUrl: 'http://localhost:4200' };

/** A fake Runner: `overrides` replace the answer of a channel; every call is recorded. */
function runner(overrides = {}) {
  const calls = [];
  const answers = { 'catalog.list': () => catalog, 'session.options': () => options, 'devices.list': () => [iphone, simulator, bootable], 'devices.boot': payload => ({ id: payload.device, name: 'x', state: 'ATTACHED' }),
    'session.plan': () => ({ status: 'READY', planDigest: 'd'.repeat(64), items: [] }), 'session.start': () => ({ id: 's1', state: 'STARTING' }), 'session.list': () => [ready], 'doctor.install': () => ({ status: 'installed' }), ...overrides };
  const call = async (channel, payload) => { calls.push([channel, payload]); return answers[channel](payload, calls); };
  return { call, calls, channels: () => calls.map(([channel]) => channel) };
}
// The intent builder is the one in mcp.mjs; here the resolved choices come back as they are, to assert what was resolved.
const run = (args, fake) => runSession({ platform: 'web', ...args }, fake.call, { buildIntent: intent => intent, pollMs: 5 });

test('projeto único por nome com acento e separador, ambiente único por regra e inicio pronto', async () => {
  const fake = runner({ 'session.options': () => ({ ...options, stages: { dev: {} }, contract: undefined }) });
  const out = await run({ project: 'loja movel' }, fake);
  assert.match(out, /projeto loja-app \(Loja Móvel\)/);
  assert.match(out, /ambiente dev — único/);
  assert.match(out, /Sessão s1: pronta em http:\/\/localhost:4200/);
  const start = fake.calls.find(([channel]) => channel === 'session.start')[1];
  assert.equal(start.intent.project, 'loja-app');
  assert.equal(start.intent.environment, 'dev');
  assert.equal(start.planDigest, 'd'.repeat(64));
});

test('ambiente de desenvolvimento escolhido pela regra quando há vários', async () => {
  const out = await run({ project: 'loja' }, runner());
  assert.match(out, /ambiente dev \(Desenvolvimento\) — o de desenvolvimento/);
});

test('ambiente citado casa por nome e ambiente sem regra para escolher devolve as opções', async () => {
  const fake = runner();
  await run({ project: 'loja', environment: 'homolog' }, fake);
  assert.equal(fake.calls.find(([channel]) => channel === 'session.plan')[1].environment, 'hml');
  const none = runner({ 'session.options': () => ({ ...options, stages: { qa: {}, hml: {} }, contract: undefined }) });
  assert.match(await run({ project: 'loja' }, none), /Falta o ambiente\. Ambientes: qa; hml/);
  assert.equal(none.channels().includes('session.plan'), false);
});

test('projeto com várias combinações devolve os candidatos, nenhum diz os nomes e o id exato vence', async () => {
  const tie = runner();
  const many = await run({ project: 'pag' }, tie);
  assert.match(many, /mais de um projeto: pagamentos \(Pagamentos\); pagamentos-web \(Pagamentos Web\)/);
  assert.equal(tie.channels().includes('session.start'), false);
  assert.match(await run({ project: 'xyz' }, runner()), /Não achei o projeto "xyz"\. Qual deles: loja-app \(Loja Móvel\); pagamentos/);
  assert.match(await run({ project: 'pagamentos' }, runner()), /projeto pagamentos \(Pagamentos\)/);
});

test('linkTo resolve pelo nome e leva o ref; projeto ligado ambíguo para', async () => {
  const fake = runner();
  const out = await run({ project: 'loja', linkTo: [{ project: 'pagamentos', ref: 'develop' }] }, fake);
  assert.match(out, /ligado a pagamentos \(Pagamentos\)/);
  assert.deepEqual(fake.calls.find(([channel]) => channel === 'session.plan')[1].linkTo, [{ project: 'pagamentos', ref: 'develop' }]);
  assert.match(await run({ project: 'loja', linkTo: [{ project: 'pag' }] }, runner()), /"pag" combina com mais de um projeto/);
});

test('plataforma que o projeto não tem para antes de planejar', async () => {
  const fake = runner({ 'session.options': () => ({ ...options, platforms: { web: {}, ios: null } }) });
  assert.match(await run({ project: 'loja', platform: 'ios' }, fake), /não tem a plataforma ios\. Plataformas: web/);
  assert.equal(fake.channels().includes('session.plan'), false);
});

test('"físico" usa o único aparelho físico conectado e diz por quê', async () => {
  const fake = runner();
  const out = await run({ project: 'loja', platform: 'ios', device: 'Físico' }, fake);
  assert.match(out, /aparelho iPhone de Ana \(USB\) — único físico conectado/);
  assert.equal(fake.calls.find(([channel]) => channel === 'session.plan')[1].device, 'ios-physical:AAAA');
});

test('físico no Android: aparelho conectado que não é emulator-', async () => {
  const fake = runner({ 'devices.list': () => [{ id: 'emulator-5554', name: 'emulator-5554', state: 'ATTACHED' }, { id: 'R58M123', name: 'R58M123', state: 'ATTACHED' }] });
  await run({ project: 'loja', platform: 'android', device: 'physical' }, fake);
  assert.equal(fake.calls.find(([channel]) => channel === 'session.plan')[1].device, 'R58M123');
});

test('físico ausente diz o que a pessoa faz e vários físicos devolvem as opções', async () => {
  const none = runner({ 'devices.list': () => [simulator] });
  assert.match(await run({ project: 'loja', platform: 'ios', device: 'físico' }, none), /Nenhum iPhone físico conectado\. A pessoa precisa .*desbloquear e tocar em Confiar/);
  assert.equal(none.channels().includes('session.start'), false);
  const two = runner({ 'devices.list': () => [iphone, { ...iphone, id: 'ios-physical:BBBB', name: 'iPhone de Bia (USB)' }] });
  assert.match(await run({ project: 'loja', platform: 'ios', device: 'físico' }, two), /Mais de um aparelho físico conectado: .*Ana.*Bia/);
});

test('simulador ligado é usado; sem ligado, o único que dá para ligar é ligado', async () => {
  const running = runner();
  assert.match(await run({ project: 'loja', platform: 'ios', device: 'simulador' }, running), /aparelho iPhone 15 \(iOS 17\) — único virtual ligado/);
  assert.equal(running.channels().includes('devices.boot'), false);
  const off = runner({ 'devices.list': () => [iphone, bootable] });
  const out = await run({ project: 'loja', platform: 'ios', device: 'emulador' }, off);
  assert.match(out, /iPhone 14 \(iOS 17\) — único virtual disponível, ligado agora/);
  assert.deepEqual(off.calls.find(([channel]) => channel === 'devices.boot')[1], { platform: 'ios', device: bootable.id });
  assert.equal(off.calls.find(([channel]) => channel === 'session.plan')[1].device, bootable.id);
});

test('sem aparelho virtual a mensagem diz o que instalar; fragmento de nome e id exato', async () => {
  const none = runner({ 'devices.list': () => [] });
  assert.match(await run({ project: 'loja', platform: 'android', device: 'emulador' }, none), /prerequisite_install com id android-emulator/);
  const fake = runner();
  await run({ project: 'loja', platform: 'ios', device: 'iphone 14' }, fake);
  assert.equal(fake.calls.find(([channel]) => channel === 'session.plan')[1].device, bootable.id);
  const exact = runner();
  await run({ project: 'loja', platform: 'ios', device: simulator.id }, exact);
  assert.equal(exact.calls.find(([channel]) => channel === 'session.plan')[1].device, simulator.id);
  assert.match(await run({ project: 'loja', platform: 'ios', device: 'iphone' }, runner()), /Aparelho "iphone" combina com mais de um/);
});

test('sem device, o Runner escolhe: nenhuma consulta de aparelhos', async () => {
  const fake = runner();
  await run({ project: 'loja', platform: 'ios' }, fake);
  assert.equal(fake.channels().includes('devices.list'), false);
  assert.equal(fake.calls.find(([channel]) => channel === 'session.plan')[1].device, undefined);
});

test('o plano instala o que falta, planeja de novo e só então inicia', async () => {
  let rounds = 0;
  const fake = runner({ 'session.plan': () => rounds++ === 0
    ? { status: 'BLOCKED', items: [{ id: 'node', status: 'blocked', message: 'Node ausente', action: { kind: 'install-tool', installId: 'node', version: '20.11.1' } }, { id: 'git', status: 'ok' }] }
    : { status: 'READY', planDigest: 'e'.repeat(64), items: [] } });
  const out = await run({ project: 'loja' }, fake);
  assert.deepEqual(fake.channels().filter(channel => /^(session\.plan|doctor\.install|session\.start)$/.test(channel)), ['session.plan', 'doctor.install', 'session.plan', 'session.start']);
  assert.deepEqual(fake.calls.find(([channel]) => channel === 'doctor.install')[1], { id: 'node', version: '20.11.1', wait: true });
  assert.equal(fake.calls.find(([channel]) => channel === 'session.start')[1].planDigest, 'e'.repeat(64));
  assert.match(out, /pronta/);
});

test('confirmação pendente, variáveis, outra sessão e instalação a concluir param e dizem o que fazer', async () => {
  const installing = { 'session.plan': () => ({ status: 'BLOCKED', items: [{ id: 'sdk', status: 'blocked', message: 'SDK ausente', action: { kind: 'install-tool', installId: 'android-sdk' } }] }) };
  const confirm = runner({ ...installing, 'doctor.install': () => { throw Object.assign(new Error(), { code: 'CONFIRMATION_REQUIRED', reason: 'Repita com confirm igual a abc.' }); } });
  const needsPerson = await run({ project: 'loja' }, confirm);
  assert.match(needsPerson, /android-sdk precisa da aprovação da pessoa na janela do Runner\. Repita com confirm igual a abc\. Depois use prerequisite_install/);
  assert.equal(confirm.channels().includes('session.start'), false);

  const busy = runner({ 'session.plan': () => ({ status: 'BLOCKED', items: [{ id: 'port', status: 'blocked', message: 'Porta ocupada.', action: { kind: 'stop-session', sessionId: 'outra' } }] }) });
  assert.match(await run({ project: 'loja' }, busy), /session_stop session="outra" só se ela não for mais necessária/);
  assert.equal(busy.channels().includes('session.stop'), false);

  const failed = runner({ ...installing, 'doctor.install': () => ({ status: 'failed', code: 'TOOLCHAIN_INSTALL_FAILED' }) });
  assert.match(await run({ project: 'loja' }, failed), /Não foi possível instalar android-sdk/);
  const waiting = runner({ ...installing, 'doctor.install': () => ({ status: 'waiting' }) });
  assert.match(await run({ project: 'loja' }, waiting), /concluir o instalador do sistema/);
});

test('o plano que não fecha em três rodadas para com as pendências', async () => {
  const fake = runner({ 'session.plan': () => ({ status: 'BLOCKED', items: [{ id: 'node', status: 'blocked', message: 'Node ausente', action: { kind: 'install-tool', installId: 'node' } }] }) });
  assert.match(await run({ project: 'loja' }, fake), /depois de 3 tentativas:\n- Node ausente/);
  assert.equal(fake.channels().filter(channel => channel === 'session.plan').length, 4);
  assert.equal(fake.channels().filter(channel => channel === 'doctor.install').length, 3);
});

test('espera até o tempo acabar e manda continuar com session; waitSeconds 0 não espera', async () => {
  const starting = runner({ 'session.list': () => [{ id: 's1', state: 'STARTING', platform: 'web' }] });
  const out = await run({ project: 'loja', waitSeconds: 0.05 }, starting);
  assert.match(out, /Sessão s1: ainda subindo \(STARTING\)\. Chame session_run com session="s1"/);
  assert.ok(starting.channels().filter(channel => channel === 'session.list').length >= 2);
  const noWait = runner({ 'session.list': () => [{ id: 's1', state: 'STARTING', platform: 'web' }] });
  await run({ project: 'loja', waitSeconds: 0 }, noWait);
  assert.equal(noWait.channels().filter(channel => channel === 'session.list').length, 1);
});

test('com session só espera, sem resolver nem planejar', async () => {
  let polls = 0;
  const fake = runner({ 'session.list': () => [polls++ ? ready : { id: 's1', state: 'STARTING', platform: 'web' }] });
  const out = await run({ project: 'loja', session: 's1' }, fake);
  assert.match(out, /Sessão s1: pronta/);
  assert.deepEqual([...new Set(fake.channels())], ['session.list', 'device.capabilities']);
});

test('sessão que falhou devolve a causa; app aberto ou servidor de pé é pronto; só compilado diz que faltou o aparelho', async () => {
  const failed = runner({ 'session.list': () => [{ id: 's1', state: 'FAILED', reason: 'MFE_PROCESS_EXITED', platform: 'web' }] });
  assert.match(await run({ project: 'loja' }, failed), /Sessão s1: FAILED\..*session_summary session="s1"/);
  const native = runner({ 'session.list': () => [{ id: 's1', state: 'RUNNING', readiness: 'APP_LAUNCHED', platform: 'ios', port: 8100 }] });
  assert.match(await run({ project: 'loja', platform: 'ios' }, native), /Sessão s1: pronta em http:\/\/localhost:8100/);
  const remote = runner({ 'session.list': () => [{ id: 's1', state: 'RUNNING', readiness: 'REMOTE_HTTP_READY', platform: 'web', remoteUrl: 'http://localhost:4201/remoteEntry.js' }] });
  assert.match(await run({ project: 'loja' }, remote), /pronta em http:\/\/localhost:4201\/remoteEntry\.js/);
  const built = runner({ 'session.list': () => [{ id: 's1', state: 'RUNNING', readiness: 'ARTIFACT_READY', platform: 'android' }] });
  assert.match(await run({ project: 'loja', platform: 'android' }, built), /compilado, mas não foi instalado nem aberto/);
});

test('erro do núcleo vira isError na ferramenta e a ferramenta tem texto', async () => {
  const call = async channel => { if (channel === 'catalog.list') throw Object.assign(new Error(), { code: 'RUNNER_NOT_OPEN' }); return null; };
  const response = await handleMessage(rpc('tools/call', { name: 'session_run', arguments: { project: 'loja', platform: 'web' } }), call, '');
  assert.equal(response.result.isError, true);
  const fake = runner();
  const ok = await handleMessage(rpc('tools/call', { name: 'session_run', arguments: { project: 'loja', platform: 'web' } }), fake.call, '');
  assert.match(ok.result.content[0].text, /\nEscolhas: projeto loja-app/);
});

test('toda ferramenta traz anotações MCP e a classificação de leitura confere', async () => {
  const listed = (await handleMessage(rpc('tools/list'), async () => null, '')).result.tools;
  const readOnly = ['cache_estimate', 'code_find', 'contract_read', 'project_variables', 'runner_status', 'projects_list', 'project_options', 'prerequisites_check', 'devices_list', 'device_view', 'session_plan', 'sessions_list', 'session_artifact', 'session_logs', 'session_request', 'session_summary', 'session_screenshot', 'device_observe', 'device_wait', 'inspector_dom', 'inspector_performance', 'inspector_store'];
  const writes = ['project_screens', 'phone_mirror', 'runner_ask', 'inspector_storage', 'cache_prune', 'session_remove', 'port_free', 'project_add', 'project_remove', 'contract_save', 'runner_update', 'session_share', 'device_capabilities', 'device_close_outside', 'device_restart', 'device_start_over', 'session_run', 'session_start', 'session_stop', 'session_verify', 'session_rerun', 'session_link', 'device_act', 'device_flow', 'device_app', 'device_environment', 'prerequisite_install', 'devices_boot', 'devices_create', 'devices_delete', 'device_open_outside', 'app_install', 'app_install_status', 'session_capture', 'session_record_start', 'session_record_stop', 'session_evidence', 'inspector_sources'];
  assert.deepEqual([...readOnly, ...writes].sort(), listed.map(tool => tool.name).sort());
  for (const tool of listed) {
    const { annotations } = tool;
    assert.ok(annotations.title && annotations.title.length <= 40, tool.name);
    assert.equal(annotations.openWorldHint, false, tool.name);
    for (const key of ['readOnlyHint', 'destructiveHint', 'idempotentHint']) assert.equal(typeof annotations[key], 'boolean', `${tool.name}.${key}`);
    assert.equal(annotations.readOnlyHint, readOnly.includes(tool.name), tool.name);
    if (annotations.readOnlyHint) assert.equal(annotations.destructiveHint, false, tool.name);
  }
  assert.deepEqual(listed.filter(tool => tool.annotations.destructiveHint).map(tool => tool.name).sort(), ['cache_prune', 'contract_save', 'device_app', 'device_environment', 'device_start_over', 'devices_delete', 'port_free', 'project_remove', 'runner_ask', 'session_remove', 'session_stop']);
  assert.equal(tools.length, listed.length);
});

test('runner_ask é a primeira ferramenta e session_run não exige campos, para retomar só com session', async () => {
  const listed = (await handleMessage(rpc('tools/list'), async () => null, '')).result.tools;
  assert.equal(listed[0].name, 'runner_ask');
  const first = listed.find(tool => tool.name === 'session_run');
  assert.equal(first.inputSchema.required, undefined);
  assert.equal(first.inputSchema.properties.waitSeconds.maximum, 240);
});

test('projeto pela pasta do checkout e por palavra inteira antes de parte do nome', async () => {
  const folders = [{ id: 'local.com-acme-loja-1a2b', checkoutPath: '/src/acme-mob-loja' }, { id: 'local.acme-fed-loja-3c4d', checkoutPath: '/src/acme-fed-loja' }, { id: 'local.acme-fed-lojaexpress-5e6f', checkoutPath: '/src/acme-fed-lojaexpress' }];
  const fake = runner({ 'catalog.list': () => folders });
  assert.match(await run({ project: 'mob-loja' }, fake), /projeto local\.com-acme-loja-1a2b/);
  assert.match(await run({ project: 'fed-loja' }, runner({ 'catalog.list': () => folders })), /projeto local\.acme-fed-loja-3c4d/);
  assert.match(await run({ project: 'lojaexpress' }, runner({ 'catalog.list': () => folders })), /projeto local\.acme-fed-lojaexpress-5e6f/);
});

test('session sozinho continua esperando; sem session, project e platform são obrigatórios', async () => {
  assert.match(await runSession({ session: 's1' }, runner().call, { buildIntent: intent => intent, pollMs: 5 }), /Sessão s1: pronta/);
  assert.match(await runSession({ project: 'loja' }, runner().call, { buildIntent: intent => intent, pollMs: 5 }), /Falta a plataforma\. Plataformas do projeto: web, android, ios/);
});

test('aviso no plano não impede instalar e iniciar', async () => {
  let round = 0;
  const fake = runner({ 'session.plan': () => round++ ? { status: 'READY', planDigest: 'f'.repeat(64), items: [{ id: 'registry', status: 'warn', message: 'Conferido depois.' }] }
    : { status: 'BLOCKED', items: [{ id: 'node', status: 'blocked', message: 'Node ausente', action: { kind: 'install-tool', installId: 'node', version: '22.1.0' } }, { id: 'registry', status: 'warn', message: 'Conferido depois.' }] } });
  assert.match(await run({ project: 'loja' }, fake), /pronta/);
  assert.deepEqual(fake.channels().filter(channel => /^(doctor\.install|session\.start)$/.test(channel)), ['doctor.install', 'session.start']);
});

test('"iPhone físico" pede o aparelho físico e o físico vem do aparelho quando ele diz', async () => {
  const fake = runner({ 'devices.list': () => [iphone, simulator, { id: 'localhost:6520', name: 'Cuttlefish', state: 'ATTACHED', physical: false }] });
  assert.match(await run({ project: 'loja', platform: 'ios', device: 'iPhone físico' }, fake), /aparelho iPhone de Ana \(USB\) — único físico conectado/);
});

test('variante pelo nome, única por regra e várias sem nome devolvem as opções', async () => {
  const withVariants = { ...options, contract: { names: { environments: options.contract.names.environments, variants: { azul: 'Loja Azul', verde: 'Loja Verde' } } } };
  const named = runner({ 'session.options': () => withVariants });
  await run({ project: 'loja', variant: 'Loja Verde' }, named);
  assert.equal(named.calls.find(([channel]) => channel === 'session.plan')[1].variant, 'verde');
  const tie = runner({ 'session.options': () => withVariants });
  assert.match(await run({ project: 'loja' }, tie), /Falta a variante\. Variantes de loja-app \(Loja Móvel\): azul \(Loja Azul\); verde \(Loja Verde\)/);
  assert.equal(tie.channels().includes('session.plan'), false);
  const single = runner({ 'session.options': () => ({ ...options, variants: ['azul'] }) });
  assert.match(await run({ project: 'loja' }, single), /variante azul — única/);
});

test('sessão idêntica a uma em andamento: session_run devolve a que existe, sem iniciar outra; escolhas diferentes iniciam normalmente', async () => {
  const same = runner({ 'session.plan': () => ({ status: 'READY', planDigest: 'd'.repeat(64), items: [], running: { id: 's1', state: 'APP_READY' } }) });
  const out = await run({ project: 'loja' }, same);
  assert.match(out, /já havia uma sessão igual em andamento: usei ela em vez de abrir outra/);
  assert.match(out, /Sessão s1: pronta em http:\/\/localhost:4200/);
  assert.equal(same.channels().includes('session.start'), false, 'não abre uma segunda');
  const blocked = runner({ 'session.plan': () => ({ status: 'BLOCKED', planDigest: null, items: [{ id: 'port', status: 'blocked', message: 'ocupada' }], running: { id: 's1', state: 'APP_READY' } }) });
  assert.match(await run({ project: 'loja' }, blocked), /usei ela/, 'mesmo com a porta ocupada pela própria sessão, não pede nada à pessoa');
  const different = runner({ 'session.plan': () => ({ status: 'READY', planDigest: 'd'.repeat(64), items: [], running: null }) });
  const started = await run({ project: 'loja' }, different);
  assert.equal(different.channels().includes('session.start'), true);
  assert.doesNotMatch(started, /usei ela/);
});

test('o pedido em palavras acha o projeto: "sessão" não entra no nome e a plataforma pedida desempata nomes parecidos', async () => {
  const projects = [{ id: 'loja-web', checkoutPath: '/src/acme-web-loja', manifest: { displayName: 'acme-web-loja', platforms: { web: {} } } },
    { id: 'loja-mobile', checkoutPath: '/src/acme-mob-loja', manifest: { displayName: 'acme-mob-loja', platforms: { android: {}, ios: {} } } }];
  for (const say of ['abre uma sessão android do mob-loja em produção', 'roda o loja no android']) {
    const chosen = [];
    const call = async (channel, payload) => { if (channel === 'catalog.list') return projects; if (channel === 'session.options') { chosen.push(payload.repositoryId); return { platforms: projects.find(project => project.id === payload.repositoryId).manifest.platforms }; } return []; };
    await runSession({ say, waitSeconds: 0 }, call, { buildIntent: args => args }).catch(() => {});
    assert.equal(chosen.at(-1), 'loja-mobile', say);
  }
});

test('servidor respondendo não é app pronto: espera a conferência do Runner e diz o que ela viu', async () => {
  const opening = { id: 's1', state: 'RUNNING', readiness: 'HTTP_READY', platform: 'web', serverUrl: 'http://localhost:4200' };
  const waiting = await run({ project: 'loja', waitSeconds: 0 }, runner({ 'session.list': () => [opening] }));
  assert.match(waiting, /Sessão s1: o servidor responde em http:\/\/localhost:4200 e o app ainda está abrindo\. Chame session_run com session="s1"/);
  assert.doesNotMatch(waiting, /pronta/);
  const failed = await run({ project: 'loja' }, runner({ 'session.list': () => [{ ...opening, appReady: 'FAILED', appReadyErrors: ['Tempo limite do probe excedido; erros do app: Uncaught SyntaxError'] }] }));
  assert.match(failed, /Sessão s1: o servidor responde, mas o app não abriu na conferência do Runner \(Tempo limite do probe excedido; erros do app: Uncaught SyntaxError\)\. Veja a tela com device_observe/);
  assert.match(await run({ project: 'loja' }, runner({ 'session.list': () => [{ ...opening, state: 'RUNNING', readiness: 'APP_LAUNCHED', platform: 'android' }] })), /Sessão s1: pronta/);
});

test('sessão que terminou sem rodar não faz esperar o tempo todo, e o único projeto não vira pergunta', async () => {
  const started = Date.now();
  const out = await run({ project: 'loja', waitSeconds: 60 }, runner({ 'session.list': () => [{ id: 's1', state: 'NOT_RUN', platform: 'web' }] }));
  assert.match(out, /Sessão s1: NOT_RUN\./);
  assert.ok(Date.now() - started < 5000);
  const single = runner({ 'catalog.list': () => [catalog[0]] });
  const picked = await run({ waitSeconds: 0 }, single);
  assert.match(picked, /projeto loja-app \(Loja Móvel\) — o único com web/);
});

const branches = { current: { name: 'feature/pay' }, branches: [{ name: 'develop', subject: 'Ajusta login' }, { name: 'feature/pay', subject: 'Pagamento' }, { name: 'main', subject: 'Release' }] };
const iosOne = { 'git.branches': () => branches, 'devices.list': () => [simulator] };

test('testar branch sem branch pergunta com as branches reais e não inicia nada', async () => {
  const fake = runner(iosOne);
  const asked = [];
  const out = await runSession({ say: 'inicia loja em testar branch', platform: 'ios' }, fake.call, { buildIntent: intent => intent, pollMs: 5, onAsk: found => asked.push(found) });
  assert.match(out, /Falta a branch para Testar branch\. Branches recentes: develop \(Ajusta login\); feature\/pay/);
  assert.equal(asked[0].field, 'ref');
  assert.deepEqual(asked[0].options.map(option => option.id), ['develop', 'feature/pay', 'main']);
  assert.equal(fake.channels().includes('session.start'), false);
});

test('testar branch com erro de digitação, branch citada e linha de início com modo, projeto e aparelho', async () => {
  const fake = runner(iosOne);
  const out = await runSession({ say: 'inicia loja em testar brach develop no simulador', platform: 'ios' }, fake.call, { buildIntent: intent => intent, pollMs: 5 });
  assert.match(out, /^Iniciou Testar branch develop · Loja Móvel · iPhone 15 \(iOS 17\)\n/);
  assert.equal(fake.calls.find(([channel]) => channel === 'session.plan')[1].ref, 'develop');
});

test('essa branch usa a atual da pasta sem perguntar', async () => {
  const fake = runner(iosOne);
  const out = await runSession({ say: 'testa essa branch da loja', platform: 'ios' }, fake.call, { buildIntent: intent => intent, pollMs: 5 });
  assert.match(out, /Iniciou Testar branch feature\/pay/);
  assert.equal(fake.calls.find(([channel]) => channel === 'session.plan')[1].ref, 'feature/pay');
});

test('sem modo dito inicia Desenvolver e diz isso; instalar nunca vira outro modo em silêncio', async () => {
  assert.match(await run({ project: 'loja' }, runner()), /^Iniciou Desenvolver \(Live Reload\) · Loja Móvel · navegador\n/);
  const fake = runner();
  const out = await runSession({ say: 'instala a loja', platform: 'web' }, fake.call, { buildIntent: intent => intent, pollMs: 5 });
  assert.match(out, /app_install/);
  assert.equal(fake.channels().includes('session.start'), false);
});

test('palavra comum parecida com branch não vira testar branch e o aparelho real vem da sessão', async () => {
  const fake = runner({ 'session.list': () => [{ ...ready, device: { name: 'Pixel 8' } }] });
  const out = await runSession({ say: 'testa a tela em branco da loja no android', platform: 'android' }, fake.call, { buildIntent: intent => intent, pollMs: 5 });
  assert.match(out, /^Iniciou Desenvolver \(Live Reload\) · Loja Móvel · Pixel 8\n/);
  assert.equal(fake.calls.find(([channel]) => channel === 'git.branches'), undefined);
});

test('pronta traz a primeira tela lida; tela ainda vazia é esperada; controle desligado nunca é ligado para isso', async () => {
  let reads = 0;
  const seen = runner({ 'device.capabilities': () => ({ state: 'ready' }), 'device.observe': () => ({ obs: 1, text: reads++ ? 'obs 1 · web · 1 nós\n[e1] button "Entrar"' : 'obs 1 · web · 0 nós' }) });
  assert.match(await run({ project: 'loja movel', environment: 'dev' }, seen), /pronta em http:\/\/localhost:4200\. Primeira tela \(não precisa ler de novo\):\nobs 1 · web · 1 nós\n\[e1\] button "Entrar"/);
  assert.equal(reads, 2);
  const off = runner({ 'device.capabilities': () => ({ state: 'off' }) });
  assert.match(await run({ project: 'loja movel', environment: 'dev' }, off), /pronta em .* Use device_observe/);
  assert.ok(!off.channels().includes('device.observe'));
});
