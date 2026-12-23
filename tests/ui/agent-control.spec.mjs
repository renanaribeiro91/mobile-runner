import { test, expect, _electron as electron } from '@playwright/test';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { crc32, deflateSync } from 'node:zlib';
import os from 'node:os';
import path from 'node:path';
import { createServer } from './renderer.mjs';

const ANDROID = '33333333-3333-4333-8333-333333333333';
const IPHONE = '66666666-6666-4666-8666-666666666666';
const WIDTH = 270, HEIGHT = 585;
const SHOTS = process.env.SHOTS_DIR;

function phonePng() {
  const rows = Buffer.alloc((WIDTH * 3 + 1) * HEIGHT);
  for (let y = 0; y < HEIGHT; y++) {
    const at = y * (WIDTH * 3 + 1);
    for (let x = 0; x < WIDTH; x++) { const bar = y < 48; rows[at + 1 + x * 3] = bar ? 16 : 40 + (x * 90) / WIDTH; rows[at + 2 + x * 3] = bar ? 120 : 90 + (y * 100) / HEIGHT; rows[at + 3 + x * 3] = bar ? 100 : 200 - (y * 80) / HEIGHT; }
  }
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(8 + data.length + 4); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), 8 + data.length); return out; };
  const header = Buffer.alloc(13); header.writeUInt32BE(WIDTH, 0); header.writeUInt32BE(HEIGHT, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

/** The core as the window sees it: what the agent does reaches the window as events the test writes to `emit.json`; what the window asks is written to `calls.jsonl`. */
const fakeCore = [
  'import { appendFileSync, existsSync, readFileSync, rmSync } from "node:fs";',
  'const fixture = () => JSON.parse(readFileSync(process.env.MR_TEST_FIXTURE, "utf8"));',
  'setInterval(() => { if (!existsSync(process.env.MR_TEST_EMIT)) return; const events = JSON.parse(readFileSync(process.env.MR_TEST_EMIT, "utf8")); rmSync(process.env.MR_TEST_EMIT); for (const event of events) process.parentPort.postMessage(event); }, 50);',
  'process.parentPort.on("message", ({ data: { id, channel, payload } }) => {',
  '  try {',
  '    const data = fixture();',
  '    let result = {};',
  '    if (["device.act", "device.approve", "settings.set"].includes(channel) || (channel === "device.capabilities" && payload.retry) || (channel === "device.agentControl" && (payload.allowed !== undefined || payload.automator !== undefined))) appendFileSync(process.env.MR_TEST_CALLS, JSON.stringify({ channel, payload }) + "\\n");',
  '    if (channel === "catalog.list") result = [];',
  '    else if (channel === "settings.get") result = payload.signingTeams && data.teamsFail ? (() => { throw new Error("RUNNER_IO_FAILURE"); })() : payload.signingTeams ? { iosSigningTeam: data.chosenTeam ?? null, signingTeams: data.teams ?? [] } : { agentMayAct: true };',
  '    else if (channel === "session.list") result = data.sessions;',
  '    else if (channel === "device.capabilities") result = data.caps?.[payload.sessionId] ?? { state: "idle" };',
  '    else if (channel === "device.agentControl") { data.agent ??= { allowed: true, automator: false, state: "idle" }; if (payload.allowed !== undefined) data.agent = { allowed: payload.allowed, automator: payload.allowed && data.agent.automator, state: "idle" }; if (payload.automator !== undefined) data.agent = { ...data.agent, automator: payload.automator, state: payload.automator ? "ready" : "idle" }; result = data.agent; }',
  '    else if (channel === "device.act" && data.actRefusal) { const error = new Error("OPERATION_UNSUPPORTED"); error.reason = data.actRefusal; throw error; }',
  '    else if (channel === "logs.query") {',
  '      const matches = (data.logs?.[payload.sessionId] ?? []).map((item, index) => ({ id: String(index).padStart(9, "0") + "-0", ...item })).filter(item => (!payload.channel || item.channel === payload.channel) && (!payload.since || item.id > payload.since));',
  '      result = payload.since ? matches.slice(0, payload.limit) : matches.slice(-payload.limit);',
  '    } else if (channel === "device.stream" && payload.action === "start") {',
  '      const send = body => process.parentPort.postMessage({ event: "device.screen", payload: { sessionId: payload.sessionId, ...body } });',
  '      setTimeout(() => { send({ kind: "meta", width: data.width, height: data.height, interactive: true }); if (!data.noImage) send({ kind: "image", data: Buffer.from(data.png, "base64") }); }, 100);',
  '    }',
  '    process.parentPort.postMessage({ id, ok: true, result });',
  '  } catch (error) { process.parentPort.postMessage({ id, ok: false, error: { code: error.message, ...(error.reason ? { reason: error.reason } : {}) } }); }',
  '});',
].join('\n');

const activity = (index, message, detail, severity = 'info') => ({ sessionId: ANDROID, ts: `2026-12-03T10:00:${String(index).padStart(2, '0')}.000Z`, channel: 'activity', severity, message, detail: { ok: true, ms: 120, ...detail } });
const note = (index, message) => ({ sessionId: ANDROID, ts: `2026-12-03T09:59:${String(index).padStart(2, '0')}.000Z`, channel: 'runner', severity: 'info', message });
const now = Date.now();
const baseFixture = () => ({
  width: WIDTH, height: HEIGHT, png: phonePng().toString('base64'),
  sessions: [
    { id: ANDROID, repositoryId: 'banco', state: 'APP_READY', stage: 'dsv', platform: 'android', createdAt: new Date(now - 12 * 60000).toISOString(), device: 'Pixel 7 (mobile-runner-36)', screen: 'interactive', emulator: true, readiness: 'APP_LAUNCHED' },
  ],
  logs: { [ANDROID]: [note(1, 'Aberto no aparelho'),
    activity(2, 'Tocou em "Entrar"', { verb: 'tap', target: { ref: 'e4', role: 'button', label: 'Entrar', rect: { x: 40, y: 300, w: 190, h: 48 } }, screen: { w: WIDTH, h: HEIGHT } }),
    activity(3, 'Digitou no campo E-mail', { verb: 'type' }),
    activity(4, 'Tocou em "Continuar"', { verb: 'tap', ok: false, ms: 2400 }, 'warn'),
    activity(5, 'Abriu /consultas', { verb: 'navigate', url: '/consultas', ms: 340 }),
    activity(6, 'Mudou a localização', { verb: 'operate', op: 'location.set', ms: 85 }),
    activity(7, 'Não agiu: o agente não tem permissão para tocar e digitar nesta sessão', { verb: 'refused', ok: undefined, ms: undefined }, 'warn')] },
});

async function start(data = baseFixture(), { theme } = {}) {
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-agent-')));
  await writeFile(path.join(dataDir, 'fake-core.mjs'), fakeCore);
  const fixtureFile = path.join(dataDir, 'fixture.json'), calls = path.join(dataDir, 'calls.jsonl'), emit = path.join(dataDir, 'emit.json');
  await writeFile(calls, '');
  await writeFile(fixtureFile, JSON.stringify(data));
  const server = await createServer({ configFile: path.resolve('vite.config.mjs'), server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: dataDir, MR_CORE_ENTRY: path.join(dataDir, 'fake-core.mjs'), MR_TEST_FIXTURE: fixtureFile, MR_TEST_CALLS: calls, MR_TEST_EMIT: emit, VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('button', { name: 'Sessões', exact: true }).click();
  return {
    page, dataDir,
    received: async () => (await readFile(calls, 'utf8')).split('\n').filter(Boolean).map(line => JSON.parse(line)),
    setFixture: next => writeFile(fixtureFile, JSON.stringify(next)),
    emit: events => writeFile(emit, JSON.stringify(events)),
    close: async () => { await app.close(); await server.close(); await rm(dataDir, { recursive: true, force: true }); },
  };
}

async function shoot(page, name) {
  if (!SHOTS) return;
  await mkdir(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}
const themes = [['Tema escuro', 'escuro'], ['Tema claro', 'claro']];
/** A key the way the keyboard layout reports it: the letters Playwright knows go through its keyboard, the others (cedilha, til, acento) arrive as the key event the browser makes for them. */
const press = (screen, letter) => /^[\x20-\x7E]$/.test(letter) ? screen.press(letter) : screen.dispatchEvent('keydown', { key: letter, bubbles: true });
const frameBox = page => page.getByTestId('device-screen').evaluate(node => { const { left, top, width, height } = node.getBoundingClientRect(); return { left, top, width, height }; });

test('Logs: o que o agente faz tem a origem Agente, uma linha de 24 px com verbo e alvo legíveis, falha marcada e duração ao abrir', async () => {
  test.setTimeout(90000);
  const runner = await start();
  const { page } = runner;
  await page.setViewportSize({ width: 1700, height: 900 });
  try {
    const view = page.getByTestId('log-view');
    await expect(view.getByText('Tocou em "Entrar"')).toBeVisible();
    for (const text of ['Digitou no campo E-mail', 'Abriu /consultas', 'Mudou a localização']) await expect(view.getByText(text)).toBeVisible();
    const rows = view.locator('.log-line');
    const heights = await rows.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().height));
    expect(heights.every(height => height === 24)).toBe(true);
    const row = rows.filter({ hasText: 'Tocou em "Entrar"' });
    await expect(row.locator('.log-origin')).toHaveText('Agente');
    await expect(rows.filter({ hasText: 'Tocou em "Continuar"' }).getByText('falhou')).toBeVisible();
    await expect(rows.filter({ hasText: 'Tocou em "Entrar"' }).getByText('falhou')).toHaveCount(0);
    await expect(rows.filter({ hasText: 'Não agiu' }).getByText('falhou')).toHaveCount(0);

    const chips = page.getByRole('group', { name: 'Origem' });
    await chips.getByRole('button', { name: /Agente/ }).click();
    await expect(rows).toHaveCount(6);
    await expect(view.getByText('Aberto no aparelho')).toHaveCount(0);
    await chips.getByRole('button', { name: /Agente/ }).click();
    await expect(view.getByText('Aberto no aparelho')).toBeVisible();

    await row.click();
    await expect(page.getByTestId('activity-detail')).toHaveText('Deu certo · 120 ms');
    await rows.filter({ hasText: 'Tocou em "Continuar"' }).click();
    await expect(page.getByTestId('activity-detail')).toHaveText('Não deu certo · 2400 ms');
    await rows.filter({ hasText: 'Abriu /consultas' }).click();
    await expect(page.getByTestId('activity-detail')).toHaveText('Deu certo · 340 ms');
    await rows.filter({ hasText: 'Não agiu' }).click();
    await expect(page.getByTestId('activity-detail')).toHaveCount(0);
    for (const [button, label] of themes) {
      await page.getByRole('button', { name: button }).click();
      await page.waitForTimeout(200);
      await shoot(page, `linha-do-tempo-${label}`);
    }
  } finally { await runner.close(); }
});

test('Aparelho: o que o agente tocou é contornado na imagem, no lugar certo, e some em cerca de 1 segundo; o toque por ponto vira um círculo', async () => {
  test.setTimeout(90000);
  const runner = await start();
  const { page } = runner;
  try {
    await expect(page.getByTestId('device-screen')).toBeVisible();
    await page.waitForTimeout(600);
    const detail = { verb: 'tap', ok: true, ms: 80, screen: { w: WIDTH, h: HEIGHT } };
    await runner.emit([{ event: 'device.activity', payload: { sessionId: ANDROID, message: 'Tocou em "Entrar"', ...detail, target: { ref: 'e4', rect: { x: 40, y: 300, w: 190, h: 48 } } } }]);
    const mark = page.getByTestId('agent-mark');
    await expect(mark).toBeVisible();
    await expect(mark).toHaveAttribute('data-kind', 'rect');
    const frame = await frameBox(page), outline = await mark.locator('.agent-mark-line').evaluate(node => { const { left, top, width, height } = node.getBoundingClientRect(); return { left, top, width, height }; });
    const scale = Math.min(frame.width / WIDTH, frame.height / HEIGHT);
    const origin = { x: frame.left + (frame.width - WIDTH * scale) / 2, y: frame.top + (frame.height - HEIGHT * scale) / 2 };
    const near = (value, expected) => Math.abs(value - expected) <= 3;
    expect(near(outline.width, 190 * scale) && near(outline.height, 48 * scale)).toBe(true);
    expect(near(outline.left - origin.x, 40 * scale) && near(outline.top - origin.y, 300 * scale)).toBe(true);
    await shoot(page, 'realce-retangulo');
    await expect(mark).toHaveCount(0, { timeout: 2500 });

    await runner.emit([{ event: 'device.activity', payload: { sessionId: ANDROID, message: 'Tocou em a tela', ...detail, at: { x: 135, y: 200 } } }]);
    await expect(mark).toHaveAttribute('data-kind', 'point');
    const dot = await mark.locator('.agent-mark-line').evaluate(node => { const { left, top, width, height } = node.getBoundingClientRect(); return { x: left + width / 2, y: top + height / 2 }; });
    expect(near(dot.x - origin.x, 135 * scale) && near(dot.y - origin.y, 200 * scale)).toBe(true);
    await shoot(page, 'realce-ponto');
    await expect(mark).toHaveCount(0, { timeout: 2500 });

    await runner.emit([{ event: 'device.activity', payload: { sessionId: '99999999-9999-4999-8999-999999999999', ...detail, at: { x: 1, y: 1 } } },
      { event: 'device.activity', payload: { sessionId: ANDROID, ...detail, screen: { w: 1000, h: 400 }, at: { x: 1, y: 1 } } }]);
    await page.waitForTimeout(400);
    await expect(mark).toHaveCount(0);
  } finally { await runner.close(); }
});

test('Aparelho: com movimento reduzido o contorno não anima e continua aparecendo e saindo', async () => {
  test.setTimeout(90000);
  const runner = await start();
  const { page } = runner;
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(page.getByTestId('device-screen')).toBeVisible();
    await page.waitForTimeout(600);
    await runner.emit([{ event: 'device.activity', payload: { sessionId: ANDROID, verb: 'tap', ok: true, ms: 80, screen: { w: WIDTH, h: HEIGHT }, target: { rect: { x: 40, y: 300, w: 190, h: 48 } } } }]);
    const mark = page.getByTestId('agent-mark');
    await expect(mark).toBeVisible();
    expect(await mark.evaluate(node => getComputedStyle(node).animationName)).toBe('none');
    await expect(mark).toHaveCount(0, { timeout: 2500 });
  } finally { await runner.close(); }
});

test('Pedido que apaga dados: um diálogo diz o quê e onde; Permitir manda o sim ao núcleo, Cancelar manda o não, e nada é aprovado sozinho', async () => {
  test.setTimeout(90000);
  const runner = await start();
  const { page } = runner;
  try {
    const request = { sessionId: ANDROID, id: '11111111-1111-4111-8111-111111111111', op: 'clear_data', app: 'br.com.banco.app', device: 'Pixel 7 (mobile-runner-36)' };
    await runner.emit([{ event: 'device.confirmation', payload: request }]);
    const dialog = page.getByRole('dialog', { name: 'Apagar os dados do app?' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('br.com.banco.app');
    await expect(dialog).toContainText('Pixel 7 (mobile-runner-36)');
    await page.waitForTimeout(500);
    expect(await runner.received()).toEqual([]);
    for (const theme of ['dark', 'light']) {
      await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
      await page.waitForTimeout(200);
      await shoot(page, `dialogo-apagar-${theme === 'dark' ? 'escuro' : 'claro'}`);
    }
    await dialog.getByRole('button', { name: 'Permitir' }).click();
    await expect(dialog).toBeHidden();
    expect(await runner.received()).toEqual([{ channel: 'device.approve', payload: { sessionId: ANDROID, id: request.id, allow: true } }]);

    const second = { sessionId: ANDROID, id: '22222222-2222-4222-8222-222222222222', op: 'uninstall', app: 'br.com.banco.app', device: 'Pixel 7 (mobile-runner-36)' };
    const third = { sessionId: ANDROID, id: '33333333-3333-4333-8333-333333333333', op: 'reset_permissions', device: 'Pixel 7 (mobile-runner-36)' };
    await runner.emit([{ event: 'device.confirmation', payload: second }, { event: 'device.confirmation', payload: second }, { event: 'device.confirmation', payload: third }]);
    const uninstall = page.getByRole('dialog', { name: 'Desinstalar o app?' });
    await expect(uninstall).toBeVisible();
    await shoot(page, 'dialogo-desinstalar');
    await uninstall.getByRole('button', { name: 'Cancelar' }).click();
    await expect(page.getByRole('dialog', { name: 'Restaurar as permissões?' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const calls = (await runner.received()).slice(1);
    expect(calls).toEqual([
      { channel: 'device.approve', payload: { sessionId: ANDROID, id: second.id, allow: false } },
      { channel: 'device.approve', payload: { sessionId: ANDROID, id: third.id, allow: false } },
    ]);

    const terms = { id: '44444444-4444-4444-8444-444444444444', op: 'accept_licenses' };
    await runner.emit([{ event: 'device.confirmation', payload: terms }]);
    const licenses = page.getByRole('dialog', { name: 'Aceitar as licenças do Android SDK?' });
    await expect(licenses).toContainText('Google');
    await licenses.getByRole('button', { name: 'Permitir' }).click();
    await expect(licenses).toBeHidden();
    expect((await runner.received()).slice(3)).toEqual([{ channel: 'device.approve', payload: { id: terms.id, allow: true } }]);

    const asks = [
      { id: '55555555-5555-4555-8555-555555555555', op: 'cache_prune', groups: ['sessions', 'artifacts', 'oldVersions'], title: 'Liberar espaço?', text: 'Apps compilados e restos de versões antigas' },
      { id: '66666666-6666-4666-8666-666666666666', op: 'remove_sessions', count: 2, sessions: ['Loja (android)', 'Pagamentos (web)'], title: 'Excluir as sessões?', text: '2 sessões paradas: Loja (android), Pagamentos (web)' },
      { id: '77777777-7777-4777-8777-777777777777', op: 'stop_port', port: 4200, program: 'node', title: 'Encerrar o programa da porta?', text: 'node que ocupa a porta 4200' },
      { id: '88888888-8888-4888-8888-888888888888', op: 'apply_update', version: '1.2.0', title: 'Atualizar o Runner?', text: 'versão 1.2.0' },
    ];
    for (const { title, text, ...request } of asks) {
      await runner.emit([{ event: 'device.confirmation', payload: request }]);
      const asked = page.getByRole('dialog', { name: title });
      await expect(asked).toContainText(text);
      await asked.getByRole('button', { name: 'Cancelar' }).click();
      await expect(asked).toBeHidden();
    }
  } finally { await runner.close(); }
});

test('"Preparando o controle" sai assim que a tela está ao vivo, sem esperar a próxima leitura do estado', async () => {
  test.setTimeout(60000);
  const data = baseFixture();
  data.caps = { [ANDROID]: { state: 'preparing' } };
  const runner = await start(data);
  const { page } = runner;
  try {
    await expect(page.getByText('Ao vivo', { exact: true })).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId('control-status')).toHaveCount(0, { timeout: 1000 });
  } finally { await runner.close(); }
});

test('Cabeçalho da sessão: uma linha calma diz que o controle do iPhone está preparando, limitado ou aberto na rede, com a ação, e some quando tudo está pronto', async () => {
  test.setTimeout(120000);
  const data = baseFixture();
  data.sessions = [{ id: IPHONE, repositoryId: 'banco', state: 'APP_READY', stage: 'dsv', platform: 'ios', createdAt: new Date(now - 60000).toISOString(), device: 'iPhone Reneco', deviceOs: 'iOS 26.5', screen: 'interactive', readiness: 'APP_LAUNCHED', deviceRequests: 3 }];
  data.logs = {};
  // Sem imagem ainda: com a tela ao vivo o controle já provou que está pronto e o aviso de preparo não aparece.
  data.noImage = true;
  const runner = await start(data);
  const { page } = runner;
  const status = page.getByTestId('control-status');
  try {
    await page.waitForTimeout(800);
    await expect(status).toHaveCount(0);
    data.caps = { [IPHONE]: { state: 'preparing' } };
    await runner.setFixture(data);
    await expect(status).toHaveText('Preparando o controle de iPhone RenecoNa primeira vez leva alguns minutos.', { timeout: 8000 });
    await expect(page.locator('[role="alert"]')).toHaveCount(0);
    for (const [button, label] of themes) { await page.getByRole('button', { name: button }).click(); await page.waitForTimeout(350); await shoot(page, `controle-preparando-${label}`); }

    data.caps = { [IPHONE]: { state: 'ready', mode: 'mirroring', modeCode: 'WDA_NO_SIGNING_TEAM' } };
    await runner.setFixture(data);
    await expect(status).toContainText('Este Mac não tem uma conta de desenvolvedor Apple', { timeout: 8000 });
    await expect(page.locator('[role="alert"]')).toHaveCount(0);
    for (const [button, label] of themes) { await page.getByRole('button', { name: button }).click(); await page.waitForTimeout(350); await shoot(page, `controle-limitado-${label}`); }

    data.caps = { [IPHONE]: { state: 'blocked', code: 'IOS_DEVICE_USB_REQUIRED', reason: 'o iPhone está bloqueado' } };
    await runner.setFixture(data);
    await expect(status).toContainText('O app está rodando, mas a tela de iPhone Reneco não aparece aqui', { timeout: 8000 });
    await expect(status).toContainText('Conecte o cabo ou deixe o iPhone desbloqueado');
    await expect(status).toContainText('Motivo: o iPhone está bloqueado.');
    await expect(status).toContainText('O app, os logs e o Live Reload continuam funcionando.');
    await expect(page.locator('[role="alert"]')).toHaveCount(0);

    data.caps = { [IPHONE]: { state: 'ready', mode: 'wda', openOnNetwork: true } };
    await runner.setFixture(data);
    await expect(status).toHaveText('Rede aberta enquanto o controle está ativoEnquanto o controle do iPhone estiver ativo, o agente no aparelho aceita comandos de quem estiver na mesma rede Wi-Fi, sem senha. Use uma rede de confiança.', { timeout: 8000 });
    for (const [button, label] of themes) { await page.getByRole('button', { name: button }).click(); await page.waitForTimeout(350); await shoot(page, `controle-rede-${label}`); }

    data.caps = { [IPHONE]: { state: 'ready', mode: 'wda' } };
    await runner.setFixture(data);
    await expect(status).toHaveCount(0, { timeout: 8000 });
  } finally { await runner.close(); }
});

/** The ⓘ beside the switch opens by keyboard and by pointer, and says the state and what it means on this platform. */
async function explains(control, ...texts) {
  const tooltip = control.page().getByRole('tooltip');
  await control.getByRole('button', { name: 'Sobre Agente pode tocar e digitar' }).focus();
  for (const text of texts) await expect(tooltip).toContainText(text);
  await control.page().keyboard.press('Escape');
  await expect(tooltip).toHaveCount(0);
  await control.getByRole('switch').focus();
}

test('Agente pode tocar e digitar: a sessão mostra a permissão e, à parte, o automatizador do iPhone; a aba Agentes guarda a escolha geral', async () => {
  test.setTimeout(90000);
  const data = baseFixture();
  data.sessions = [{ id: IPHONE, repositoryId: 'banco', state: 'APP_READY', appStatus: 'OPEN', stage: 'dsv', platform: 'ios', createdAt: new Date(now - 60000).toISOString(), device: 'iPhone Reneco', deviceOs: 'iOS 26.5', screen: 'interactive', readiness: 'APP_LAUNCHED' }];
  data.logs = {};
  const runner = await start(data);
  const { page } = runner;
  const control = page.getByTestId('agent-control');
  const asked = async () => (await runner.received()).filter(call => call.channel === 'device.agentControl').map(call => call.payload);
  try {
    await expect(control).toContainText('Agente pode tocar e digitar');
    await expect(control.getByRole('switch')).toBeChecked();
    await expect(control.getByRole('switch')).toBeChecked();
    await expect(control.getByRole('button', { name: 'Abrir automatizador' })).toBeVisible();
    await explains(control, 'O agente pode tocar, digitar, rolar e navegar no app', 'Só aqui existe o automatizador: um app que o Runner abre no aparelho, porque o iOS não aceita toques de fora sem ele.');
    await expect(control).not.toContainText('Claude');
    await shoot(page, 'sessao-iphone-permitido');
    expect((await control.boundingBox()).height, 'o controle ocupa uma linha só: o espaço é do aparelho e dos logs').toBeLessThanOrEqual(36);
    await runner.emit([{ event: 'agents.activity', payload: { active: true, sessions: [IPHONE] } }]);
    await expect(control.getByTestId('agent-acting')).toHaveText('Agindo');
    await runner.emit([{ event: 'agents.activity', payload: { active: false, sessions: [] } }]);
    await expect(control.getByTestId('agent-acting')).toHaveText('Parado');
    await control.getByRole('button', { name: 'Abrir automatizador' }).click();
    await expect(control.locator('.agent-session-automator')).toContainText('Aberto');
    await shoot(page, 'sessao-iphone-automatizador');
    await control.getByRole('button', { name: 'Fechar automatizador' }).click();
    await expect(control.getByRole('button', { name: 'Abrir automatizador' })).toBeVisible();
    await expect(control.getByRole('switch')).toBeChecked();
    await control.getByRole('switch').click();
    await expect(control).toContainText('Só leitura');
    await explains(control, 'O agente ainda inicia a sessão, lê logs e rede, usa o inspetor e tira prints. Ele não toca nem digita.');
    await shoot(page, 'sessao-iphone-so-leitura');
    expect(await asked()).toEqual([{ sessionId: IPHONE, automator: true }, { sessionId: IPHONE, automator: false }, { sessionId: IPHONE, allowed: false }]);
    await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: /^Agentes/ }).click();
    const all = page.getByRole('switch', { name: 'Agente pode tocar e digitar' });
    await expect(all).toBeChecked();
    await expect(page.getByRole('region', { name: 'O que o agente pode fazer no app' }).getByText('Só aqui existe o automatizador: um app que o Runner abre no aparelho, porque o iOS não aceita toques de fora sem ele.')).toBeVisible();
    await all.uncheck();
    await expect.poll(async () => (await runner.received()).filter(call => call.channel === 'settings.set').map(call => call.payload)).toContainEqual({ agentMayAct: false });
  } finally { await runner.close(); }
});

for (const [platform, line] of [['android', 'Nenhum app aparece na tela e não há automatizador.'], ['web', 'Nada é instalado e não há automatizador.']]) {
  test(`Agente pode tocar e digitar em ${platform}: a mesma permissão, sem automatizador`, async () => {
    test.setTimeout(90000);
    const data = baseFixture();
    data.logs = {};
    if (platform === 'web') data.sessions = [{ id: IPHONE, repositoryId: 'banco', state: 'RUNNING', stage: 'dsv', platform, createdAt: new Date(now - 60000).toISOString(), serverUrl: 'http://127.0.0.1:4300' }];
    const runner = await start(data);
    const control = runner.page.getByTestId('agent-control');
    try {
      await expect(control.getByRole('switch')).toBeChecked();
      await expect(control.locator('.agent-session-automator')).toHaveCount(0);
      await explains(control, line);
      await shoot(runner.page, `sessao-${platform}-permitido`);
      await control.getByRole('switch').click();
      await expect(control).toContainText('Só leitura');
    } finally { await runner.close(); }
  });
}

const GADGETS = [
  ['android', 'Pixel 7', 'Android 15'],
  ['ios', 'iPhone Reneco', 'iOS 26.5'],
];
for (const [platform, device, os] of GADGETS) {
  test(`Controle de ${platform}: preparar demais, aparelho que não está, em uso ou recusando têm o aviso próprio e a ação que pede ao núcleo para tentar de novo`, async () => {
    test.setTimeout(120000);
    const data = baseFixture();
    data.sessions = [{ id: IPHONE, repositoryId: 'banco', state: 'APP_READY', appStatus: 'OPEN', stage: 'dsv', platform, createdAt: new Date(now - 60000).toISOString(), device, deviceOs: os, screen: 'interactive', readiness: 'APP_LAUNCHED', deviceRequests: 3 }];
    data.logs = {};
    const runner = await start(data);
    const { page } = runner;
    const status = page.getByTestId('control-status');
    const cases = [
      [{ state: 'failed', code: 'CONTROL_NOT_READY', reason: 'o agente está abrindo', action: 'retry' }, `O controle de ${device} não ficou pronto`, 'Tentar de novo'],
      [{ state: 'notfound', code: 'DEVICE_UNREACHABLE', action: 'recheck' }, `${device} não foi encontrado`, 'Verificar de novo'],
      [{ state: 'busy', code: 'DEVICE_BUSY', action: 'recheck' }, `${device} está em uso por outro programa`, 'Verificar de novo'],
      [{ state: 'blocked', code: 'IOS_DEVICE_NOT_TRUSTED', action: 'recheck' }, `a tela de ${device} não aparece aqui`, 'Verificar de novo'],
    ];
    try {
      for (const [caps, title, action] of cases) {
        data.caps = { [IPHONE]: caps };
        await runner.setFixture(data);
        await expect(status).toContainText(title, { timeout: 8000 });
        await expect(page.locator('[role="alert"]')).toHaveCount(0);
        const button = status.getByRole('button', { name: action });
        await expect(button).toBeVisible();
        await button.click();
        await expect.poll(async () => (await runner.received()).filter(call => call.channel === 'device.capabilities').length).toBeGreaterThan(0);
        const call = (await runner.received()).filter(item => item.channel === 'device.capabilities').at(-1);
        expect(call.payload).toEqual({ sessionId: IPHONE, retry: true });
      }
      data.caps = { [IPHONE]: { state: 'blocked', code: 'IOS_DEVICE_LOCKED', action: 'recheck' } };
      await runner.setFixture(data);
      await expect(status).toContainText(`Desbloqueie ${device}`, { timeout: 8000 });
      await expect(status).toContainText('O Runner continua sozinho');
      await expect(status.getByRole('button')).toHaveCount(0);
      data.caps = { [IPHONE]: { state: 'ready' } };
      await runner.setFixture(data);
      await expect(status).toHaveCount(0, { timeout: 8000 });
    } finally { await runner.close(); }
  });
}

test('Digitação no canvas do Android: letra com acento segue para o núcleo e, quando ele recusa, o motivo aparece no aviso da tela', async () => {
  test.setTimeout(90000);
  const runner = await start();
  const { page } = runner;
  try {
    const screen = page.getByTestId('device-screen');
    await expect(screen).toBeVisible();
    await page.waitForTimeout(600);
    await screen.focus();
    for (const letter of 'maçã é bom') await press(screen, letter);
    await expect.poll(async () => (await runner.received()).length).toBeGreaterThan(0);
    const typed = (await runner.received()).filter(call => call.channel === 'device.act').map(call => call.payload);
    expect(typed.every(payload => payload.action === 'type' && payload.check === false && payload.sessionId === ANDROID)).toBe(true);
    expect(typed.map(payload => payload.text).join('')).toBe('maçã é bom');
    await expect(page.getByText(/não envia letras com acento/)).toHaveCount(0);

    const data = baseFixture();
    data.actRefusal = 'O Android só recebe letras sem acento, números e símbolos comuns por aqui. Para acentos, escreva em um campo da página (WebView).';
    await runner.setFixture(data);
    await screen.focus();
    await press(screen, 'ã');
    await expect(page.getByText(data.actRefusal)).toBeVisible();
    for (const [button, label] of themes) { await page.getByRole('button', { name: button }).click(); await page.waitForTimeout(350); await shoot(page, `acento-recusado-${label}`); }
  } finally { await runner.close(); }
});

test('Ajustes: com mais de uma equipe de assinatura o campo aparece e guarda a escolha; com uma só ele não existe', async () => {
  test.setTimeout(90000);
  const data = baseFixture();
  data.teams = [{ id: 'AB12CD34EF', name: 'Empresa Alfa' }, { id: 'ZZ99YY88XX', name: 'Empresa Beta' }];
  const runner = await start(data);
  const { page } = runner;
  try {
    await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
    await page.getByText('Equipe de assinatura do iPhone').click();
    const field = page.getByLabel('Equipe');
    await expect(field).toHaveValue('');
    await expect(field.locator('option')).toContainText(['Automática (a primeira da lista)', 'Empresa Alfa (AB12CD34EF)', 'Empresa Beta (ZZ99YY88XX)']);
    await field.selectOption('ZZ99YY88XX');
    await expect(page.getByText('Equipe salva. Vale para as próximas sessões em iPhone.')).toBeVisible();
    expect((await runner.received()).at(-1)).toEqual({ channel: 'settings.set', payload: { iosSigningTeam: 'ZZ99YY88XX' } });
    await field.selectOption('');
    await expect.poll(async () => (await runner.received()).at(-1)?.payload).toEqual({ iosSigningTeam: null });
    for (const [button, label] of themes) { await page.getByRole('button', { name: button }).click(); await page.waitForTimeout(350); await shoot(page, `ajustes-equipe-${label}`); }
  } finally { await runner.close(); }

  const single = baseFixture();
  single.teams = [{ id: 'AB12CD34EF' }];
  const alone = await start(single);
  try {
    await alone.page.getByRole('button', { name: 'Ajustes', exact: true }).click();
    await alone.page.waitForTimeout(800);
    await expect(alone.page.getByText('Equipe de assinatura do iPhone')).toHaveCount(0);
  } finally { await alone.close(); }

  const gone = baseFixture();
  gone.teams = [{ id: 'AB12CD34EF', name: 'Empresa Alfa' }, { id: 'ZZ99YY88XX', name: 'Empresa Beta' }];
  gone.chosenTeam = 'GONE000000';
  const moved = await start(gone);
  try {
    await moved.page.getByRole('button', { name: 'Ajustes', exact: true }).click();
    await moved.page.getByText('Equipe de assinatura do iPhone').click();
    await expect(moved.page.getByText('A equipe escolhida (GONE000000) não está mais neste Mac. O Runner usa Empresa Alfa (AB12CD34EF).')).toBeVisible();
  } finally { await moved.close(); }

  const broken = baseFixture();
  broken.teamsFail = true;
  const failed = await start(broken);
  try {
    await failed.page.getByRole('button', { name: 'Ajustes', exact: true }).click();
    await expect(failed.page.getByText('Não foi possível ler as equipes de assinatura agora.')).toBeVisible();
    await expect(failed.page.locator('[role="alert"]')).toHaveCount(0);
  } finally { await failed.close(); }
});

test('Logs: rede com servidor e tamanho e atividade do agente alinham na mesma grade, sem rolagem horizontal, em 1280, 900 e 800 px (a janela não fica menor), nos dois temas', async () => {
  test.setTimeout(90000);
  const data = baseFixture();
  const http = (index, text, detail) => ({ sessionId: ANDROID, ts: `2026-12-03T10:01:${String(index).padStart(2, '0')}.000Z`, channel: 'http', severity: 'info', message: text, detail });
  data.logs[ANDROID].push(
    http(1, 'GET 200 /api/consultas/proximas?pagina=1 · 184 ms', { method: 'GET', host: 'api.exemplo.com', status: 200, size: 18432 }),
    http(2, 'POST 500 /api/agendamentos · 2310 ms', { method: 'POST', host: 'agendamento.exemplo.com.br', status: 500, size: 1536000 }),
    http(3, 'GET falhou /api/perfil', { method: 'GET', host: 'api.exemplo.com', failed: true }),
    activity(7, 'Digitou no campo Senha do cartão de benefícios', { verb: 'type', ok: false, ms: 90 }, 'warn'));
  const runner = await start(data);
  const { page } = runner;
  try {
    const view = page.getByTestId('log-view');
    for (const [button, label] of themes) {
      await page.getByRole('button', { name: button }).click();
      for (const width of [1280, 900, 800]) {
        await page.setViewportSize({ width, height: 800 });
        await page.waitForTimeout(400);
        await view.scrollIntoViewIfNeeded();
        const rows = view.locator('.log-line');
        await expect(rows).toHaveCount(11);
        const geometry = await view.evaluate(node => ({ over: node.scrollWidth - node.clientWidth,
          heights: [...node.querySelectorAll('.log-line')].map(item => Math.round(item.getBoundingClientRect().height)),
          rights: [...node.querySelectorAll('.log-line')].map(item => Math.round([...item.children].filter(cell => cell.getClientRects().length).at(-1).getBoundingClientRect().right)),
          lefts: [...node.querySelectorAll('.log-line .log-message')].map(item => Math.round(item.getBoundingClientRect().left)),
          clipped: [...node.querySelectorAll('.log-line .log-num')].map(item => item.scrollWidth - item.clientWidth),
          overlap: [...node.querySelectorAll('.log-line')].map(line => { const first = line.querySelector('.log-num'), pieces = [...line.querySelectorAll('.log-message > *')].map(item => item.getBoundingClientRect()); return first ? Math.max(0, ...pieces.filter(item => item.width).map(item => item.right - first.getBoundingClientRect().left)) : 0; }) }));
        expect(geometry.over).toBeLessThanOrEqual(0);
        expect(new Set(geometry.heights)).toEqual(new Set([24]));
        expect(new Set(geometry.rights).size).toBe(1);
        expect(new Set(geometry.lefts).size).toBe(1);
        expect(Math.max(...geometry.clipped)).toBeLessThanOrEqual(0);
        expect(Math.max(...geometry.overlap)).toBeLessThanOrEqual(0);
        await shoot(page, `grade-dos-logs-${label}-${width}`);
      }
    }
  } finally { await runner.close(); }
});
