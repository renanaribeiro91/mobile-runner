import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildSteps } from '../../../../../../src/contexts/observation/domain/report/steps/step-by-step.mjs';
import { createStepRecorder } from '../../../../../../src/contexts/observation/application/recording/step-recorder.mjs';
import { readRequest, saveRequest } from '../../../../../../src/contexts/observation/infrastructure/logs/storage/requests/request-store.mjs';
import { newEventId } from '../../../../../../src/contexts/observation/infrastructure/logs/reading/log-event.mjs';
import { createSession } from '../../../../../../src/contexts/sessions/application/store/session-store.mjs';
import { dataDir } from '../../../../../../src/shared/files/paths/paths.mjs';
import { answersOf, appEvent } from '../../../../../../src/contexts/devices/infrastructure/android/app/app-events.mjs';

const T0 = Date.parse('2026-01-01T10:00:00.000Z');
const http = (at, message, extra = {}) => ({ id: `id${at}`, ts: new Date(T0 + at).toISOString(), channel: 'http', severity: 'info', message, detail: { host: 'api.exemplo.com' }, ...extra });
const step = (at, action, extra = {}) => ({ at: T0 + at, action, link: true, ...extra });
const build = (steps, logs = [], extra = {}) => buildSteps({ steps, logs, from: T0, to: T0 + 60000, ...extra });

test('cada chamada fica no passo que a causou; a repetida conta uma vez, a resposta aparece como objeto e arquivos do app ficam fora', () => {
  const { entries, leftOut } = build([step(4000, 'tap', { name: 'Entrar' }), step(23000, 'tap', { name: 'Pedidos' }), step(23500, 'screen', { alert: 'Falha ao carregar' })], [
    http(4400, 'POST 200 /login?token=abc · 340 ms'), http(4500, 'GET 200 /assets/logo.png · 10 ms'),
    http(24300, 'GET 500 /pedidos · 1200 ms'), http(25600, 'GET 500 /pedidos · 1200 ms'), http(50000, 'GET 200 /ping · 5 ms'),
    http(4600, 'POST 204 /g/collect?en=login_sucesso · 5 ms', { detail: { host: 'www.google-analytics.com' } }),
  ], { exchanges: { id4400: { response: '{"perfil":{"plano":"ouro"}}' }, id24300: { response: '{"erro":"Serviço indisponível"}' } } });
  assert.deepEqual(entries, [
    { at: 4000, title: 'Tocou em “Entrar”', failed: false, notes: ['POST /login 200, 340 ms', { text: 'Resposta:', object: '{\n  "perfil": {\n    "plano": "ouro"\n  }\n}' }, 'Analytics: login_sucesso'] },
    { at: 23000, title: 'Tocou em “Pedidos”', failed: true, notes: ['GET /pedidos 500, 1,2 s (2 vezes)', { text: 'Resposta:', object: '{\n  "erro": "Serviço indisponível"\n}' }, 'Na tela: “Falha ao carregar”'] }]);
  assert.equal(leftOut, 2);
});

test('câmera, permissão e notificação contadas pelo app e pelo aparelho viram um passo só, com a volta dita', () => {
  const { entries } = build([step(1000, 'away', { place: 'camera' }), step(1200, 'away', { place: 'other' }), step(1300, 'away'), step(9000, 'back'), step(9100, 'back'),
    step(12000, 'permission', { name: 'Camera' }), step(12900, 'permission', { name: 'câmera', answer: 'granted' }), step(20000, 'notification', { name: 'Pedido atualizado' })]);
  assert.deepEqual(entries.map(entry => [entry.title, ...entry.notes]), [['Abriu a câmera', 'Voltou ao app em 00:09'], ['O app pediu uma permissão (câmera): permitida'], ['Chegou uma notificação do app: “Pedido atualizado”']]);
});

test('na janela do navegador, trocar de janela não é passo; documento e e-mail no texto da tela não vão para o arquivo; toque sem nome e sem efeito some', () => {
  const { entries } = build([step(1000, 'away'), step(2000, 'back'), step(3000, 'tap', { name: 'Ana 123.456.789-00 ana@exemplo.com' }), step(5000, 'tap', { name: '', link: false }), step(6000, 'fill', { name: 'Senha' })], [], { platform: 'web' });
  assert.deepEqual(entries.map(entry => entry.title), ['Tocou em “Ana ••• •••”', 'Preencheu “Senha”']);
});

test('falha sem toque e app que fechou aparecem como falha; o que houve depois do fim do vídeo não entra', () => {
  const { entries } = build([step(30000, 'closed'), step(45000, 'closed'), step(61000, 'tap', { name: 'Depois' })], [http(5000, 'GET 503 /config · 20 ms')]);
  assert.deepEqual(entries.map(entry => [entry.title, entry.failed]), [['O app fez uma chamada sozinho, e ela falhou', true], ['O app fechou sozinho', true]]);
});

test('o arquivo sai ao lado do vídeo, com o nome dele, e só quando a gravação pediu', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'mr-steps-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  let clock = T0, unwatched = 0;
  const recorder = createStepRecorder({ read: async () => ({ root, state: { platform: 'android', repositoryId: 'loja', stage: 'hml', device: { name: 'Pixel 8' } } }), projectName: async () => 'Loja', settleMs: 0, now: () => clock,
    logs: async () => [http(9000, 'GET 401 /perfil · 50 ms', { detail: { host: 'api.exemplo.com', status: 401 } })], readBody: async () => ({ response: { text: '{"token":"segredo","erro":"sessão expirada"}' } }), watchPhone: () => () => { unwatched += 1; } });
  const video = path.join(root, 'pedidos.mp4');
  recorder.note('s', { kind: 'step', action: 'tap', name: 'Cedo' });
  assert.equal(await recorder.save('s', video), undefined);
  await recorder.start('s');
  clock = T0 + 9500; recorder.note('s', { kind: 'step', t: 1, age: 1000, action: 'tap', name: 'Perfil', link: true });
  clock = T0 + 52000; recorder.end('s'); clock = T0 + 58000;
  const file = await recorder.save('s', video);
  assert.equal(file, path.join(root, 'pedidos.md'));
  const text = await readFile(file, 'utf8');
  assert.match(text, /- Projeto: Loja\n/);
  assert.match(text, /- Vídeo: pedidos\.mp4 \(00:52\)\n- Resultado: 1 passo, 1 falha \(passo 1\)/);
  assert.match(text, /\*\*00:08 · 1\. Tocou em “Perfil”\*\* · falhou\n\n- GET \/perfil 401, 50 ms\n- Resposta:\n\n  ```json\n  \{\n    "token": "•••",\n    "erro": "sessão expirada"\n  \}\n  ```\n/);
  assert.doesNotMatch(text, /segredo/);
  assert.equal(unwatched, 1);
});

test('o registro do Android diz para onde a pessoa foi e a resposta à permissão', () => {
  const line = (tag, fields) => `1767261600.123  600  700 I ${tag}: [${fields}]`;
  assert.deepEqual(appEvent(line('wm_set_resumed_activity', '0,com.google.android.GoogleCamera/.CameraActivity,x'), 'br.loja'), { action: 'away', place: 'camera' });
  assert.deepEqual(appEvent(line('wm_set_resumed_activity', '0,br.loja/.MainActivity,x'), 'br.loja'), { action: 'back' });
  assert.deepEqual(appEvent(line('wm_set_resumed_activity', '0,com.google.android.permissioncontroller/com.android.Grant,x'), 'br.loja'), { action: 'asking' });
  assert.deepEqual(appEvent(line('am_crash', '4321,0,br.loja,0,java.lang.NullPointerException'), 'br.loja'), { action: 'closed' });
  assert.equal(appEvent(line('am_crash', '4321,0,com.outro,0,x'), 'br.loja'), null);
  assert.deepEqual([...answersOf('      android.permission.CAMERA: granted=true, flags=[ USER_SET|USER_SENSITIVE_WHEN_GRANTED]\n')], [['CAMERA', 'true true']]);
});

test('o teclado mostrado na tela vira um passo só, sem os números, e a resposta de erro sai sem dados da pessoa', () => {
  const { entries } = build([step(1000, 'keys'), step(1300, 'keys'), step(1600, 'keys'), step(3000, 'tap', { name: 'Confirmar' })], [http(3400, 'POST 422 /login · 80 ms')],
    { exchanges: { id3400: { response: '{"erro":"CPF inválido","cpf":"123","accessToken":"abc.def","contato":{"email":"a@b.com"},"code":"E42"}' } } });
  assert.deepEqual(entries.map(entry => entry.title), ['Digitou em um teclado mostrado na tela', 'Tocou em “Confirmar”']);
  assert.deepEqual(JSON.parse(entries[1].notes[1].object), {"erro":"CPF inválido","cpf":"•••","accessToken":"•••","contato":{"email":"•••"},"code":"E42"});
});

test('uma gravação nova que começa enquanto a anterior é salva não é apagada', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'mr-steps-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const recorder = createStepRecorder({ read: async () => ({ root, state: { platform: 'web' } }), projectName: async () => '', settleMs: 30, logs: async () => [], readBody: async () => null });
  await recorder.start('s');
  const first = recorder.save('s', path.join(root, 'um.mp4'));
  await recorder.start('s');
  assert.equal(await first, path.join(root, 'um.md'));
  assert.equal(recorder.active('s'), true);
  recorder.drop('s');
  assert.equal(recorder.active('s'), false);
});

const analytics = (at, message, host = 'www.google-analytics.com') => http(at, message, { detail: { host } });
const objectsOf = entry => entry.notes.map(line => typeof line === 'string' ? line : [line.text, JSON.parse(line.object)]);

test('o evento de analytics mostra o objeto que o app mandou, pela ponte do app, no endereço ou no corpo da chamada', () => {
  const { entries } = build([step(1000, 'tap', { name: 'Comprar' }),
    step(1100, 'analytics', { name: 'comprar', data: { name: 'comprar', params: { nome_tela: 'Carrinho', valor: 1299.9, dia: '2026-01-10', email: 'a@b.com', cpf: 12345678900 } } }),
    step(1150, 'analytics', { name: 'sem_dados' })], [
    analytics(1200, 'POST 204 /g/collect · 5 ms'), analytics(1300, 'POST 200 /v1/batch · 5 ms', 'api.segment.io'), http(1400, 'POST 204 /g/collect · 5 ms')], { exchanges: {
    id1200: { url: 'https://www.google-analytics.com/g/collect?v=2&en=add_to_cart&ep.origem=vitrine&epn.value=10.5&cu=BRL&pr1=idSKU1~nmCamisa~pr10', request: '' },
    id1300: { request: '{"batch":[{"event":"Pedido","properties":{"itens":2}},{"event":"Fim"}]}' },
    id1400: { url: 'https://metricas.exemplo.com/g/collect?v=2', request: 'en=page_view&ep.pagina=home\r\nen=scroll&epn.percent=90' } } });
  assert.deepEqual(objectsOf(entries[0]), [
    ['Analytics: comprar', { nome_tela: 'Carrinho', valor: 1299.9, dia: '2026-01-10', email: '•••', cpf: '•••' }], 'Analytics: sem_dados',
    ['Analytics: add_to_cart', { origem: 'vitrine', value: 10.5, currency: 'BRL', items: [{ item_id: 'SKU1', item_name: 'Camisa', price: '10' }] }],
    ['Analytics: Pedido', { itens: 2 }], 'Analytics: Fim', ['Analytics: page_view', { pagina: 'home' }], ['Analytics: scroll', { percent: 90 }]]);
});

test('um objeto grande é cortado e diz onde está inteiro; resposta que não é objeto sai como texto', () => {
  const { entries } = build([step(1000, 'tap', { name: 'Lista' })], [http(1200, 'GET 200 /lista · 5 ms'), http(1300, 'GET 200 /versao · 5 ms')], { exchanges: {
    id1200: { response: JSON.stringify(Array.from({ length: 900 }, (_, id) => ({ id }))) }, id1300: { response: 'versão 3 Bearer abc.def' } } });
  const [, list, , version] = entries[0].notes;
  assert.ok(list.object.length < 4100);
  assert.match(list.object, /cortado aqui; o objeto inteiro está nos Logs da sessão$/);
  assert.equal(version, 'Resposta: versão 3 Bearer [redigido]');
});

test('o arquivo traz o objeto das requisições guardadas na sessão, também quando deram certo, e o do evento que veio pela ponte', async t => {
  const { root } = await createSession(dataDir);
  t.after(() => rm(root, { recursive: true, force: true }));
  const pedido = { ...http(1200, 'GET 200 /pedidos · 5 ms'), id: newEventId(T0 + 1200) }, ga = { ...analytics(1300, 'POST 204 /g/collect · 5 ms'), id: newEventId(T0 + 1300) };
  await saveRequest(root, pedido.id, { url: 'https://api.exemplo.com/pedidos', status: 200, responseHeaders: { 'Content-Type': 'application/json' } }, { responseBody: Buffer.from('{"itens":[{"sku":"A```1"}],"accessToken":"segredo"}') });
  await saveRequest(root, ga.id, { url: 'https://www.google-analytics.com/g/collect?v=2', status: 204, requestHeaders: { 'Content-Type': 'text/plain;charset=UTF-8' } }, { requestBody: Buffer.from('en=ver_pedidos&ep.origem=menu') });
  let clock = T0;
  const recorder = createStepRecorder({ read: async () => ({ root, state: { platform: 'web' } }), projectName: async () => '', settleMs: 0, now: () => clock, logs: async () => [pedido, ga], readBody: readRequest });
  await recorder.start('s');
  clock = T0 + 1000; recorder.note('s', { kind: 'step', action: 'tap', name: 'Pedidos', link: true });
  clock = T0 + 1100; recorder.note('s', { kind: 'step', action: 'analytics', name: 'menu', data: { name: 'menu', params: { texto: 'x'.repeat(5000) } } });
  clock = T0 + 5000;
  const text = await readFile(await recorder.save('s', path.join(root, 'v.mp4')), 'utf8');
  assert.match(text, /- Resposta:\n\n {2}````json\n {2}\{\n {4}"itens": \[\n[\s\S]*"sku": "A```1"[\s\S]*"accessToken": "•••"\n {2}\}\n {2}````\n/);
  assert.match(text, /- Analytics: ver\\_pedidos\n\n {2}```json\n {2}\{\n {4}"origem": "menu"\n {2}\}\n/);
  assert.match(text, /"texto": "x{5000}"/);
  assert.doesNotMatch(text, /segredo|cortado/);
});
