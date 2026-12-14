import { createRequire } from 'node:module';
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises';
import { crc32, deflateSync } from 'node:zlib';
import os from 'node:os';
import path from 'node:path';

const repo = path.resolve(import.meta.dirname, '../..');
const output = path.join(repo, '.godmode/runs/fechamento/m1');
const require = createRequire(path.join(repo, 'package.json'));
const { _electron: electron } = require('@playwright/test');
const WIDTH = 270, HEIGHT = 585;

function phonePng() {
  const rows = Buffer.alloc((WIDTH * 3 + 1) * HEIGHT);
  for (let y = 0; y < HEIGHT; y++) {
    const at = y * (WIDTH * 3 + 1);
    for (let x = 0; x < WIDTH; x++) {
      const bar = y < 48;
      rows[at + 1 + x * 3] = bar ? 16 : 40 + (x * 90) / WIDTH;
      rows[at + 2 + x * 3] = bar ? 120 : 90 + (y * 100) / HEIGHT;
      rows[at + 3 + x * 3] = bar ? 100 : 200 - (y * 80) / HEIGHT;
    }
  }
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(8 + data.length + 4); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), 8 + data.length); return out; };
  const header = Buffer.alloc(13); header.writeUInt32BE(WIDTH, 0); header.writeUInt32BE(HEIGHT, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

const fakeCore = [
  'import { readFileSync } from "node:fs";',
  'const fixture = () => JSON.parse(readFileSync(process.env.MR_TEST_FIXTURE, "utf8"));',
  'process.parentPort.on("message", ({ data: { id, channel, payload } }) => {',
  '  try {',
  '    const data = fixture();',
  '    let result = {};',
  '    if (channel === "catalog.list") result = [{ id: "loja", manifest: { displayName: "loja-app", stages: { dsv: { label: "Desenvolvimento" } } } }];',
  '    else if (channel === "settings.get") result = {};',
  '    else if (channel === "session.list") result = data.sessions;',
  '    else if (channel === "logs.query") result = (data.logs[payload.sessionId] ?? []).filter(item => !payload.channel || item.channel === payload.channel).slice(-payload.limit);',
  '    else if (channel === "device.stream" && payload.action === "start") {',
  '      const send = body => process.parentPort.postMessage({ event: "device.screen", payload: { sessionId: payload.sessionId, ...body } });',
  '      setTimeout(() => { send({ kind: "meta", width: data.width, height: data.height, interactive: true });',
  '        send({ kind: "image", data: Buffer.from(data.png, "base64") }); }, 100);',
  '    }',
  '    process.parentPort.postMessage({ id, ok: true, result });',
  '  } catch (error) { process.parentPort.postMessage({ id, ok: false, error: { code: error.message } }); }',
  '});',
].join('\n');

const ID = { stopped: '11111111-1111-4111-8111-111111111111', running: '22222222-2222-4222-8222-222222222222', failed: '33333333-3333-4333-8333-333333333333' };
const at = index => `2026-11-28T15:43:${String(index % 60).padStart(2, '0')}.000Z`;
const log = (sessionId, index, channel, severity, message) => ({ sessionId, ts: at(index), channel, severity, message });
const warnings = (sessionId, count) => Array.from({ length: count }, (_, index) => log(sessionId, 10 + (index % 20), 'build', 'warn',
  `Warning: <workspace>/node_modules/canvg/lib/index.es.js depends on 'core-js/modules/es.string.${['ends-with', 'includes', 'match', 'replace', 'split', 'trim'][index % 6]}${index}.js'. CommonJS or AMD dependencies can cause optimization bailouts.`));
const start = Date.now() - 12 * 60000;
const common = { repositoryId: 'loja', stage: 'dsv', createdAt: new Date(start).toISOString() };
const scenarios = {
  parada: {
    sessions: [{ ...common, id: ID.stopped, state: 'STOPPED', platform: 'ios', device: 'iPhone Reneco (Wi-Fi)', appInspector: 'NOT_LISTED', artifact: { name: 'App.app', kind: 'app', sha256: 'a'.repeat(64), bytes: 245500000, appId: 'br.com.example.app', signature: 'adhoc' } }],
    logs: { [ID.stopped]: [log(ID.stopped, 1, 'runner', 'info', 'Copiando a versão do código'), log(ID.stopped, 2, 'runner', 'info', 'Instalando as dependências do projeto'), ...warnings(ID.stopped, 120),
      log(ID.stopped, 40, 'build', 'info', 'Build at: 2026-11-28T18:43:44.190Z - Hash: 8848ee75fee5401c - Time: 34071ms'),
      log(ID.stopped, 41, 'build', 'info', '** Angular Live Development Server is listening on localhost:4200, open your browser on http://localhost:4200/ **'),
      log(ID.stopped, 42, 'runner', 'info', 'Reaproveitando App.app (mesma versão do código, variáveis e passos da última compilação; SHA-256 conferido).'),
      log(ID.stopped, 43, 'runner', 'info', 'Reaproveitando App.app levou 1.3 s.'),
      log(ID.stopped, 44, 'runner', 'info', 'Instalando e abrindo br.com.example.app em iPhone Reneco (Wi-Fi).'),
      log(ID.stopped, 45, 'runner', 'warn', 'Não consigo ver o console nem a rede do app no iPhone. Ligue Ajustes → Apps → Safari → Avançado → Inspetor Web; começo a registrar sozinho assim que ligar.')] },
  },
  rodando: {
    sessions: [{ ...common, id: ID.running, state: 'APP_READY', platform: 'android', device: 'Pixel 7 (mobile-runner-36)', screen: 'interactive', emulator: true, readiness: 'APP_LAUNCHED', live: 'ACTIVE', deviceRequests: 14, appWarnings: 2 }],
    logs: { [ID.running]: [log(ID.running, 1, 'runner', 'info', 'Copiando a versão do código'), ...warnings(ID.running, 60), log(ID.running, 41, 'runner', 'info', 'Aberto no aparelho'),
      log(ID.running, 42, 'console', 'info', 'Angular is running in development mode.'), log(ID.running, 43, 'http', 'info', 'GET 200 http://10.0.2.2:14200/main.js'), log(ID.running, 44, 'console', 'warn', 'Deprecated API usage detected.')] },
  },
  falhou: {
    sessions: [{ ...common, id: ID.failed, state: 'FAILED', platform: 'ios', device: 'iPhone 16 (Simulator)', reason: 'IOS_SIGNING_PROFILE_MISSING' }],
    logs: { [ID.failed]: [log(ID.failed, 1, 'runner', 'info', 'Copiando a versão do código'), ...warnings(ID.failed, 8), log(ID.failed, 30, 'build', 'error', 'error: Signing for "App" requires a development team.'),
      log(ID.failed, 31, 'runner', 'error', 'A compilação do iPhone falhou.')] },
  },
};

const themes = [['dark', 'Tema escuro'], ['light', 'Tema claro']];
const widths = [[1280, 800], [1600, 1000]];
const only = process.argv[2];
await mkdir(output, { recursive: true });
const png = phonePng().toString('base64');
const timings = {};
for (const [name, data] of Object.entries(scenarios)) {
  if (only && only !== name) continue;
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-m1-')));
  await writeFile(path.join(dataDir, 'fake-core.mjs'), fakeCore);
  await writeFile(path.join(dataDir, 'fixture.json'), JSON.stringify({ ...data, width: WIDTH, height: HEIGHT, png }));
  const app = await electron.launch({ args: ['.'], cwd: repo, env: { ...process.env, MR_DATA_DIR: dataDir, MR_CORE_ENTRY: path.join(dataDir, 'fake-core.mjs'), MR_TEST_FIXTURE: path.join(dataDir, 'fixture.json') } });
  try {
    const page = await app.firstWindow();
    page.on('pageerror', error => console.error('PAGEERROR', error.message));
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole('navigation').getByRole('button', { name: 'Sessões', exact: true }).waitFor();
    await page.waitForTimeout(4500);
    const opened = await page.evaluate(() => new Promise(resolve => {
      const started = performance.now();
      window.__trace = []; const seen = new Set();
      new MutationObserver(() => { for (const sel of ['section.sessions', '.skeleton', '[data-testid="session-space"]', '[data-testid="device-screen"]', '[data-testid="log-view"]']) if (!seen.has(sel) && document.querySelector(sel)) { seen.add(sel); window.__trace.push([sel, Math.round(performance.now() - started)]); } }).observe(document.body, { childList: true, subtree: true });
      const watch = new MutationObserver(() => { if (document.querySelector('[data-testid="session-space"]')) { watch.disconnect(); resolve(Math.round(performance.now() - started)); } });
      watch.observe(document.body, { childList: true, subtree: true });
      [...document.querySelectorAll('nav button')].find(button => button.textContent.trim() === 'Sessões').click();
    }));
    timings[name] = opened;
    console.log('TRACE', JSON.stringify(await page.evaluate(() => window.__trace)));
    timings[name + '_ipc'] = await page.evaluate(async () => { const t = performance.now(); await window.runner.invoke('session.list', {}); return Math.round(performance.now() - t); });
    if (data.sessions[0].screen) await page.getByTestId('device-screen').waitFor({ timeout: 10000 });
    await page.waitForTimeout(900);
    for (const [theme, button] of themes) {
      await page.getByRole('button', { name: button }).click();
      for (const [width, height] of widths) {
        await page.setViewportSize({ width, height });
        await page.mouse.move(width - 5, height - 5);
        await page.waitForTimeout(350);
        await page.screenshot({ path: path.join(output, `${name}-${theme}-${width}.png`) });
      }
      await page.setViewportSize({ width: 420, height: 900 });
      await page.waitForTimeout(350);
      await page.screenshot({ path: path.join(output, `${name}-${theme}-420.png`), fullPage: true });
    }
  } finally { await app.close(); await rm(dataDir, { recursive: true, force: true }); }
}
console.log('ABERTURA_MS', JSON.stringify(timings));
