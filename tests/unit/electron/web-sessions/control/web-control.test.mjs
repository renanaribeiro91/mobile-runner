import test from 'node:test';
import assert from 'node:assert/strict';
import { fitWindow, handleWebCommand, webMethods } from '../../../../../electron/web-sessions/control/web-control.mjs';
import { createWebCommandBridge } from '../../../../../src/contexts/devices/infrastructure/web/operations/web-command-bridge.mjs';

const SESSION = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const ask = (message, { attached = true, sendCommand = async () => ({ ok: 1 }), present = true, wait = 0 } = {}) => {
  const answers = [];
  const sent = [];
  const debuggerOf = { isAttached: () => attached, sendCommand: async (method, params) => { sent.push([method, params]); return sendCommand(method, params); } };
  const handled = handleWebCommand(message, { open: () => present ? { webContents: { debugger: debuggerOf } } : null, core: { postMessage: answer => answers.push(answer) }, controlWaitMs: wait });
  return { handled, answers, sent, settle: () => new Promise(resolve => setImmediate(resolve)) };
};
const command = (method, params, extra = {}) => ({ id: 'c1', channel: 'web.command', payload: { sessionId: SESSION, method, ...(params ? { params } : {}), ...extra } });

test('só os métodos da lista fechada chegam ao navegador da sessão', async () => {
  for (const method of [...webMethods].filter(item => !item.startsWith('Runner.'))) {
    const params = { a: 1, url: 'https://exemplo.com/' };
    const seen = ask(command(method, params));
    await seen.settle();
    assert.deepEqual(seen.sent, [[method, params]], method);
    assert.deepEqual(seen.answers, [{ channel: 'web.result', id: 'c1', ok: true, value: { ok: 1 } }]);
  }
  for (const method of ['Runtime.enable', 'Browser.close', 'Page.setDocumentContent', 'Network.getResponseBody', 'DOM.setFileInputFiles', 'Storage.clearDataForOrigin', 'Target.createTarget', 'Fetch.enable', 'Debugger.enable', '']) {
    const seen = ask(command(method));
    assert.equal(seen.handled, true);
    assert.deepEqual(seen.answers, [{ channel: 'web.result', id: 'c1', ok: false, error: { code: 'WEB_COMMAND_DENIED' } }], method);
    assert.deepEqual(seen.sent, []);
  }
});

test('Page.navigate só aceita endereço http ou https', () => {
  for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,x', 'about:blank', '', undefined, 7]) {
    const seen = ask(command('Page.navigate', { url }));
    assert.equal(seen.answers[0].error.code, 'WEB_COMMAND_DENIED', String(url));
    assert.deepEqual(seen.sent, []);
  }
});

test('parâmetros e identificador mal formados são recusados antes de tocar no navegador', () => {
  for (const bad of [command('Page.reload', [1]), command('Page.reload', undefined, { params: null }), command('Page.reload', 'x'), command('Page.reload', { big: 'x'.repeat(1024 * 1024) }), command('Page.reload', undefined, { sessionId: '../x' }), { id: 'c1', channel: 'web.command', payload: {} }]) {
    const seen = ask(bad);
    assert.equal(seen.answers[0].error.code, 'WEB_COMMAND_DENIED');
    assert.deepEqual(seen.sent, []);
  }
  assert.equal(ask({ channel: 'secrets.resolve', id: 'x' }).handled, false);
  assert.equal(ask({ channel: 'web.command' }).handled, false);
});

test('sem janela ou sem depurador responde indisponível; falha do navegador vira WEB_COMMAND_FAILED com a mensagem', async () => {
  for (const options of [{ present: false }, { attached: false }]) { const gone = ask(command('Page.reload'), options); await gone.settle(); assert.equal(gone.answers[0].error.code, 'WEB_CONTROL_UNAVAILABLE'); }
  const seen = ask(command('Runtime.evaluate', { expression: '1' }), { sendCommand: async () => { throw new Error('Cannot find context with specified id'); } });
  await seen.settle();
  assert.deepEqual(seen.answers[0], { channel: 'web.result', id: 'c1', ok: false, error: { code: 'WEB_COMMAND_FAILED', message: 'Cannot find context with specified id' } });
});

test('a ponte do core pede e recebe pelo mesmo id, e traduz recusa e indisponibilidade', async () => {
  const posted = [];
  const bridge = createWebCommandBridge({ postMessage: message => posted.push(message) }, { timeoutMs: 50 });
  const pending = bridge.command(SESSION, 'Page.reload', { ignoreCache: true });
  assert.deepEqual(posted[0], { id: posted[0].id, channel: 'web.command', payload: { sessionId: SESSION, method: 'Page.reload', params: { ignoreCache: true } } });
  assert.equal(bridge.receive({ channel: 'secrets.result', id: posted[0].id }), false);
  assert.equal(bridge.receive({ channel: 'web.result', id: posted[0].id, ok: true, value: { done: 1 } }), true);
  assert.deepEqual(await pending, { done: 1 });
  const denied = bridge.command(SESSION, 'Browser.close');
  bridge.receive({ channel: 'web.result', id: posted[1].id, ok: false, error: { code: 'WEB_COMMAND_DENIED' } });
  await assert.rejects(denied, { code: 'WEB_COMMAND_DENIED' });
  const failed = bridge.command(SESSION, 'Page.reload');
  bridge.receive({ channel: 'web.result', id: posted[2].id, ok: false, error: { code: 'QUALQUER', message: 'falhou lá' } });
  await assert.rejects(failed, error => error.code === 'WEB_COMMAND_FAILED' && error.details.reason === 'falhou lá');
  await assert.rejects(bridge.command(SESSION, 'Page.reload'), { code: 'CORE_TIMEOUT' });
  const broken = createWebCommandBridge({ postMessage: () => { throw new Error('canal fechado'); } });
  await assert.rejects(broken.command(SESSION, 'Page.reload'), /canal fechado/);
});

test('Runner.pageSize diz o tamanho em que a página está, sem abrir janela nem usar o depurador', async () => {
  const answers = [];
  const window = { on() {}, getContentSize: () => [1280, 828], webContents: { debugger: { isAttached: () => true, sendCommand: async () => ({}) } } };
  const run = (method, params, target, extra) => handleWebCommand(command(method, params, extra), { open: () => target, peek: () => target, core: { postMessage: answer => answers.push(answer) } });
  const size = { width: 402, height: 874, deviceScaleFactor: 3, mobile: true, touch: true, scale: 1, fit: true };
  run('Runner.showPageAt', size, window);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(answers.pop().value, { scale: 828 / 874 });
  run('Runner.pageSize', undefined, window, { peek: true });
  assert.deepEqual(answers.pop().value, size);
  run('Runner.pageSize', undefined, null, { peek: true });
  assert.deepEqual(answers.pop(), { channel: 'web.result', id: 'c1', ok: true, value: null });
});

const fakeWindow = (maximized = false) => { const w = { maximized, minimized: false, isMaximized: () => w.maximized, isMinimized: () => w.minimized, restore: () => { w.minimized = false; }, maximize: () => { w.maximized = true; }, unmaximize: () => { w.maximized = false; }, webContents: {} }; return w; };

test('Janela inteira maximiza a janela e sair dela devolve o tamanho anterior, sem encolher o que já estava maximizado', () => {
  const normal = fakeWindow(); normal.minimized = true;
  fitWindow(normal, 'maximize'); assert.deepEqual([normal.maximized, normal.minimized], [true, false]);
  fitWindow(normal, 'restore'); assert.equal(normal.maximized, false);
  const already = fakeWindow(true);
  fitWindow(already, 'maximize'); fitWindow(already, 'restore'); assert.equal(already.maximized, true);
  fitWindow(normal, 'restore'); assert.equal(normal.maximized, false);
});

test('Runner.window só aceita maximize e restore e não passa pelo depurador', () => {
  const window = fakeWindow(); const answers = [];
  const run = params => handleWebCommand(command('Runner.window', params), { open: () => window, core: { postMessage: answer => answers.push(answer) } });
  assert.equal(run({ mode: 'maximize' }), true); assert.equal(window.maximized, true);
  run({ mode: 'restore' }); assert.equal(window.maximized, false);
  run({ mode: 'fullscreen' });
  assert.deepEqual(answers.map(answer => answer.ok), [true, true, false]);
  assert.equal(answers[2].error.code, 'WEB_COMMAND_DENIED');
});

test('ler o histórico da página não abre a janela da sessão; qualquer outro comando abre', async () => {
  const opened = [], peeked = [];
  const answers = [];
  const window = { webContents: { debugger: { isAttached: () => true, sendCommand: async () => ({ currentIndex: 0, entries: [] }) } } };
  const run = (method, peek) => handleWebCommand({ id: 'c1', channel: 'web.command', payload: { sessionId: SESSION, method, ...(peek ? { peek } : {}) } },
    { open: id => { opened.push(id); return window; }, peek: id => { peeked.push(id); return null; }, core: { postMessage: answer => answers.push(answer) } });
  run('Page.getNavigationHistory', true);
  assert.deepEqual([opened.length, peeked.length, answers.at(-1).error?.code], [0, 1, 'WEB_CONTROL_UNAVAILABLE']);
  run('Page.reload', true);
  assert.deepEqual([opened.length, peeked.length], [1, 1]);
});

test('ler um valor da página (a posição, o endereço) também não abre a janela da sessão', () => {
  const opened = [];
  const answers = [];
  handleWebCommand({ id: 'c2', channel: 'web.command', payload: { sessionId: SESSION, method: 'Runtime.evaluate', params: { expression: '1' }, peek: true } },
    { open: id => { opened.push(id); return null; }, peek: () => null, core: { postMessage: answer => answers.push(answer) } });
  assert.deepEqual([opened.length, answers[0].error.code], [0, 'WEB_CONTROL_UNAVAILABLE']);
});

test('janela que ainda carrega ou refaz o depurador ganha um instante antes de o controle ser dado como indisponível', async () => {
  const answers = [];
  let attached = false;
  const debuggerOf = { isAttached: () => attached, sendCommand: async () => ({ ok: 1 }) };
  handleWebCommand(command('Page.reload'), { open: () => ({ webContents: { debugger: debuggerOf } }), core: { postMessage: answer => answers.push(answer) }, controlWaitMs: 2000 });
  setTimeout(() => { attached = true; }, 200);
  await new Promise(resolve => setTimeout(resolve, 600));
  assert.deepEqual(answers, [{ channel: 'web.result', id: 'c1', ok: true, value: { ok: 1 } }]);
});

test('Runner.window espera a janela que acabou de abrir, em vez de seguir para o depurador', async () => {
  for (const [method, params, check] of [['Runner.window', { mode: 'maximize' }, answer => answer.ok === true]]) {
    const answers = []; let opened = 0;
    const open = () => { opened += 1; return opened < 3 ? { webContents: {} } : fakeWindow(); };
    assert.equal(handleWebCommand(command(method, params), { open, core: { postMessage: answer => answers.push(answer) }, controlWaitMs: 2000 }), true);
    for (let turn = 0; turn < 100 && !answers.length; turn += 1) await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(answers.length, 1, method);
    assert.ok(check(answers[0]), `${method}: ${JSON.stringify(answers[0])}`);
  }
  const answers = [];
  handleWebCommand(command('Runner.window', { mode: 'maximize' }), { open: () => ({ webContents: {} }), core: { postMessage: answer => answers.push(answer) }, controlWaitMs: 60 });
  for (let turn = 0; turn < 50 && !answers.length; turn += 1) await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(answers[0].error.code, 'WEB_CONTROL_UNAVAILABLE');
});

test('gravar a janela da sessão: começa e para no processo principal, e os códigos de gravação chegam ao núcleo como são', async () => {
  const calls = [];
  const window = { webContents: { debugger: { isAttached: () => true, sendCommand: async () => ({}) } } };
  const recorder = {
    start: async (id, target, file) => { calls.push(['start', id, target === window, file]); if (calls.length > 1) throw Object.assign(new Error(), { code: 'RECORDING_ALREADY_RUNNING' }); return { file: `${file}.mp4` }; },
    stop: async id => { calls.push(['stop', id]); return { files: ['/d/v.mp4'] }; },
  };
  const answers = [];
  const send = message => handleWebCommand(message, { open: () => window, core: { postMessage: answer => answers.push(answer) }, recorder });
  const settle = () => new Promise(resolve => setImmediate(resolve));
  send(command('Runner.recordStart', { file: '/d/v' })); await settle();
  send(command('Runner.recordStart', { file: '/d/v' })); await settle();
  send(command('Runner.recordStop')); await settle();
  assert.deepEqual(calls, [['start', SESSION, true, '/d/v'], ['start', SESSION, true, '/d/v'], ['stop', SESSION]]);
  assert.deepEqual(answers.map(answer => answer.ok ? answer.value : answer.error), [{ file: '/d/v.mp4' }, { code: 'RECORDING_ALREADY_RUNNING' }, { files: ['/d/v.mp4'] }]);
  const posted = [];
  const bridge = createWebCommandBridge({ postMessage: message => posted.push(message) });
  const pending = bridge.command(SESSION, 'Runner.recordStart', { file: '/d/v' });
  bridge.receive({ channel: 'web.result', id: posted[0].id, ok: false, error: { code: 'RECORDING_ALREADY_RUNNING' } });
  await assert.rejects(pending, { code: 'RECORDING_ALREADY_RUNNING' });
  const none = []; handleWebCommand(command('Runner.recordStop'), { open: () => window, core: { postMessage: answer => none.push(answer) } }); await settle();
  assert.deepEqual(none[0].error, { code: 'CAPTURE_UNSUPPORTED' }, 'sem gravador, diz que não grava');
});

test('gravar logo depois de abrir a sessão espera a janela carregar, em vez de dizer que ela não existe', async () => {
  const answers = [], recorded = [], window = { webContents: {} };
  let looks = 0;
  handleWebCommand(command('Runner.recordStart', { file: '/d/v' }), { open: () => ++looks > 2 ? window : null, core: { postMessage: answer => answers.push(answer) }, controlWaitMs: 2000,
    recorder: { start: async (_id, target) => { recorded.push(target); return { file: '/d/v.mp4' }; }, stop: async () => ({}) } });
  for (let i = 0; i < 100 && !answers.length; i++) await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual([answers[0].ok, recorded], [true, [window]]);
  handleWebCommand(command('Runner.recordStart', { file: '/d/v' }), { open: () => null, core: { postMessage: answer => answers.push(answer) }, controlWaitMs: 150, recorder: { start: async () => assert.fail('sem janela'), stop: async () => ({}) } });
  for (let i = 0; i < 100 && answers.length < 2; i++) await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(answers[1].error.code, 'WEB_CONTROL_UNAVAILABLE');
});
