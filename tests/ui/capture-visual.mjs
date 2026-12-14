// Visual pass: every main screen and state, light and dark, wide and narrow, with the core stubbed.
// Usage: node tests/ui/capture-visual.mjs <output folder> [scene filter]
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { createServer } from './renderer.mjs';

const repo = path.resolve(import.meta.dirname, '../..');
const out = path.resolve(process.argv[2] ?? path.join(repo, 'tests/ui/evidence/visual'));
const only = process.argv[3];
const { _electron: electron } = createRequire(path.join(repo, 'package.json'))('@playwright/test');
await mkdir(out, { recursive: true });

const iso = minutes => new Date(Date.now() - minutes * 60000).toISOString();
const GB = 1024 ** 3, MB = 1024 ** 2;
const ok = { available: true };
const platforms = { web: {}, android: {}, ios: {} };
const repository = { id: 'loja', defaultBranch: 'develop', checkoutPath: '/work/loja', manifest: { displayName: 'loja-app', stages: { dsv: { label: 'Desenvolvimento' }, hml: { label: 'Homologação' } }, platforms, variants: [] } };
const refs = {
  current: { name: 'feat/login', subject: 'ajusta o login', committedAt: iso(120), unpushed: true, dirty: false },
  branches: [{ name: 'feat/login', subject: 'ajusta o login', committedAt: iso(120), unpushed: true }, { name: 'develop', subject: 'junta a release', committedAt: iso(4320), unpushed: false }],
  tags: [{ name: 'v1.2.0', subject: 'versão 1.2.0', committedAt: iso(57600) }],
};
const options = {
  stages: { dsv: {}, hml: {} }, platforms, variants: [],
  contract: { names: { environments: {}, variants: {} }, requires: [{ name: 'api' }],
    availability: { '': { dsv: { web: ok, android: ok, ios: ok }, hml: { web: ok, android: ok, ios: { available: false, reason: 'O iPhone precisa de um Mac com Xcode.' } } } } },
};
const devices = {
  android: [{ id: 'emulator-5554', name: 'Pixel 8', state: 'ATTACHED', view: ok }, { id: 'R58M123', name: 'Galaxy S23', state: 'ATTACHED', physical: true, view: { available: false, reason: 'Ligue o aparelho para ver a tela.' } }],
  ios: [{ id: 'A1B2', name: 'iPhone 16 (iOS 18)', state: 'ATTACHED', view: ok }, { id: 'iphone:0000', name: 'iPhone de Bia (USB)', state: 'ATTACHED', physical: true, view: { available: false, reason: 'Para ver a tela do iPhone, inicie uma sessão nele: a imagem aparece assim que o Runner terminar de preparar o controle do aparelho.' } }],
};
const usage = {
  sessions: { bytes: 2.1 * GB, freed: 2.1 * GB }, artifacts: { bytes: 2.4 * GB, freed: 0.6 * GB }, oldVersions: { bytes: 4.3 * GB, freed: 4.3 * GB },
  dependencies: { bytes: 9.8 * GB, freed: 9.8 * GB }, installerCaches: { bytes: 2.9 * GB, freed: 0, blocked: 'live-session' }, gitCache: { bytes: 600 * MB, freed: 0 },
  nodeRuntimes: { bytes: 190 * MB, freed: 0 }, androidSdk: { bytes: 6.2 * GB, freed: 0 }, jdks: { bytes: 0, freed: 0 }, iosTools: { bytes: 360 * MB, freed: 0 },
  sessionRecords: { bytes: 12 * MB, freed: 0 }, evidence: { bytes: 4.4 * GB, freed: 0 }, workingCopies: { bytes: 700 * MB, freed: 0 },
};
const contract = {
  schemaVersion: 3, node: '18.20.2',
  environments: { dsv: { name: 'Desenvolvimento', web: { scripts: ['config:dsv', 'start'], port: 4200 }, android: { scripts: ['build:android'], flavor: 'dsv' } }, hml: { name: 'Homologação', android: { scripts: ['build:hml'] } } },
  variables: [{ name: 'API_URL' }], provides: { name: 'remote:carrinho', path: '/remoteEntry.js' }, requires: [{ name: 'remote:login', variable: 'LOGIN_URL' }],
};
const prerequisites = [
  { id: 'git', status: 'ok', message: 'Git 2.43' }, { id: 'node', status: 'ok', message: 'Node 20' }, { id: 'npm', status: 'ok', message: 'npm 10' },
  { id: 'disk', status: 'warn', message: 'Pouco espaço livre: 6 GB.', action: 'Libere espaço.' },
  { id: 'java', status: 'ok', message: 'Java 17' }, { id: 'adb', status: 'blocked', message: 'Conexão com o aparelho não encontrada.', action: 'Instale as ferramentas do Android.' },
  { id: 'xcode', status: 'ok', message: 'Xcode 16' },
];

const web = { id: '44444444-4444-4444-8444-444444444444', repositoryId: 'loja', state: 'RUNNING', stage: 'hml', platform: 'web', createdAt: iso(60), serverUrl: 'http://127.0.0.1:4200', readiness: 'HTTP_READY', sourceMode: 'local' };
const android = { id: '33333333-3333-4333-8333-333333333333', repositoryId: 'loja', state: 'APP_READY', stage: 'dsv', platform: 'android', createdAt: iso(12), device: 'Pixel 8 (mobile-runner-36)', screen: 'interactive', emulator: true, readiness: 'APP_LAUNCHED', liveReload: { state: 'ACTIVE' }, sourceMode: 'ref', ref: 'develop', deviceRequests: 14, appWarnings: 2, appInspector: 'AVAILABLE' };
const failedStop = { id: '55555555-5555-4555-8555-555555555555', repositoryId: 'loja', state: 'STOP_FAILED', stage: 'dsv', platform: 'ios', createdAt: iso(200), device: 'iPhone 16 (Simulator)', reason: 'PROCESS_STOP_FAILED', sourceMode: 'ref', ref: 'develop' };
const failed = { ...failedStop, id: '66666666-6666-4666-8666-666666666666', reason: 'IOS_SIGNING_PROFILE_MISSING' };
const liveStates = ['CONFIGURED', 'ACTIVE', 'UNAVAILABLE', 'FAILED'].map((state, index) => ({ ...android, id: `7777777${index}-7777-4777-8777-777777777777`, createdAt: iso(3 + index), liveReload: { state, ...(state === 'FAILED' ? { code: 'LIVE_RELOAD_FAILED', action: 'restart' } : {}) } }));
const op = (id, state, extra = {}) => ({ id, key: `android:emulator-5554`, kind: 'branch', platform: 'android', device: { id: 'emulator-5554', name: 'Pixel 8' }, request: {}, state, log: [{ at: iso(2), state: 'QUEUED', severity: 'info', message: 'Aguardando.' }], createdAt: iso(3), updatedAt: iso(1),
  source: { kind: 'branch', repositoryId: 'loja', stage: 'dsv', ref: 'develop' }, ...extra });
const installs = [op('00000000-0000-4000-8000-000000000001', 'DONE', { installed: { appId: 'br.com.exemplo.app' }, warning: 'INSTALL_OPENED_AND_CLOSED' }), op('00000000-0000-4000-8000-000000000002', 'FAILED', { error: 'DISK_BUDGET_INSUFFICIENT', source: { kind: 'file', name: 'app.apk', appId: 'br.com.exemplo.app' }, kind: 'file' }), op('00000000-0000-4000-8000-000000000003', 'BUILDING')];

const logsFor = id => Array.from({ length: 12 }, (_, i) => ({ sessionId: id, id: String(i).padStart(9, '0') + '-0', ts: iso(10 - i * 0.5), channel: ['runner', 'build', 'console', 'http'][i % 4], severity: i === 5 ? 'warn' : 'info', message: ['Copiando a versão do código', 'Build concluído em 34 s', 'Angular is running in development mode.', 'GET 200 http://10.0.2.2:14200/main.js'][i % 4] }));
const metrics = { at: iso(0), collected: false, heapUsedBytes: 4194304, heapTotalBytes: 8388608, domNodes: 120, documents: 1, eventListeners: 3, layouts: 2, styleRecalcs: 4, layoutSeconds: 0.01, scriptSeconds: 0.02 };

const base = {
  catalog: [repository], refs, options, devices, usage, contract, prerequisites, sessions: [android, web], installs: [], logs: {},
  inspector: { 'inspector.storage': { origin: 'http://x', kind: 'local', databases: [], items: [{ key: 'chave', value: 'valor' }] }, 'inspector.performance': metrics, 'inspector.store': { fail: 'INSPECTOR_UNAVAILABLE', reason: 'Este app foi instalado sem Live Reload.' } },
  update: { current: '0.1.21', latest: '0.1.21', notes: '', available: false, previous: null },
  plan: { status: 'BLOCKED', planDigest: null, items: [] },
  check: { platform: 'android', kind: 'apk', appId: 'br.com.exemplo.app', name: 'app.apk', problem: null },
};

const install = state => state;
function stubInit(initial) {
  let saved = null; try { saved = sessionStorage.getItem('__s'); } catch {}
  window.__s = saved ? JSON.parse(saved) : initial;
  window.__listeners = new Set();
  window.__calls = [];
  window.__send = (event, payload) => { for (const listener of window.__listeners) listener({ event, payload }); };
  window.runner = {
    pathOf: () => '/Users/pessoa/Downloads/app.apk',
    on: listener => { window.__listeners.add(listener); return () => window.__listeners.delete(listener); },
    invoke: async (channel, payload = {}) => {
      const s = window.__s;
      window.__calls.push(channel);
      switch (channel) {
        case 'catalog.list': return s.catalog;
        case 'git.branches': return payload.resolve ? { resolved: s.refs.branches.find(b => b.name === payload.resolve) ?? s.refs.branches[0] } : s.refs;
        case 'session.options': return s.options;
        case 'devices.list': return s.devices[payload.platform] ?? [];
        case 'session.list': return s.sessions;
        case 'session.linkable': return [];
        case 'session.plan': return s.plan;
        case 'logs.query': return (s.logs[payload.sessionId] ?? []).slice(-payload.limit);
        case 'install.list': return { operations: s.installs };
        case 'install.check': return s.check;
        case 'files.pick': return { paths: ['/Users/pessoa/Downloads/app.apk'] };
        case 'cache.estimate': return { bytesFreed: 0, groups: Object.fromEntries((payload.groups ?? []).map(g => [g, s.usage[g]])), failed: [] };
        case 'doctor.run': return { prerequisites: s.prerequisites };
        case 'prerequisites.catalog': return { prerequisites: [] };
        case 'settings.get': return {};
        case 'update.check': return s.update;
        case 'contract.read': return { repositoryId: 'loja', file: '.mobile-runner.json', version: { mode: 'local', branch: 'feat/login', sha: 'a' }, folderBranch: 'feat/login', editable: true, scripts: ['start', 'build:android'], present: true, contract: s.contract, platforms: ['web', 'android'] };
        case 'agents.status': return { clients: [], connected: false };
        case 'device.capabilities': return { available: true, actions: [] };
        case 'devices.watch': case 'inspector.close': return { closed: true };
        case 'inspector.open': return { url: 'http://127.0.0.1:9/devtools/?t=1', via: 'web' };
        case 'device.stream': return {};
        default:
          if (channel.startsWith('inspector.')) { const answer = s.inspector[channel]; if (answer?.fail) throw new Error(JSON.stringify({ code: answer.fail, prerequisites: [], reason: answer.reason })); return answer ?? {}; }
          return [];
      }
    },
  };
}

const server = await createServer();
await server.listen();
const app = await electron.launch({ args: [path.join(repo, 'tests/ui/blank-window-main.cjs')] });
const page = await app.firstWindow();
page.on('pageerror', error => console.error('PAGEERROR', error.message));
page.on('console', message => { if (message.type() === 'error') console.error('CONSOLE', message.text().slice(0, 200)); });
await page.addInitScript(stubInit, base);
await page.goto(server.resolvedUrls.local[0]);
await page.evaluate(() => document.fonts.ready);

const nav = name => page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: name === 'Ajustes' ? /^Ajustes/ : name, exact: name !== 'Ajustes' }).click();
const set = patch => page.evaluate(patch => { Object.assign(window.__s, patch); sessionStorage.setItem('__s', JSON.stringify(window.__s)); }, patch);
const seed = async patch => { await set(patch); await page.reload(); await page.waitForTimeout(300); };
const reset = () => page.evaluate(() => { sessionStorage.removeItem('__s'); });
const widths = [[1280, 900], [400, 900]];
const overflow = [];
async function shoot(name) {
  for (const [theme, label] of [['dark', 'Tema escuro'], ['light', 'Tema claro']]) {
    await page.getByRole('group', { name: 'Tema' }).getByRole('button', { name: label }).click();
    for (const [width, height] of widths) {
      await page.setViewportSize({ width, height });
      await page.mouse.move(2, 2);
      await page.waitForTimeout(250);
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (extra > 1) overflow.push(`${name} ${theme} ${width}: ${extra}px`);
      await page.screenshot({ path: path.join(out, `${name}-${theme}-${width}.png`), fullPage: true, animations: 'disabled' });
    }
  }
}
const scenes = [];
const scene = (name, run) => scenes.push([name, run]);
const text = name => page.getByText(name).first();

scene('nova-branch', async () => { await nav('Nova sessão'); const s = page.getByRole('region', { name: 'Nova sessão' }); await s.getByRole('radio', { name: 'Branch' }).check(); await page.waitForTimeout(300); });
scene('nova-checkout', async () => { await nav('Nova sessão'); const s = page.getByRole('region', { name: 'Nova sessão' }); await s.getByRole('radio', { name: 'Live Reload' }).check(); await s.getByRole('radio', { name: 'Android' }).check(); await page.waitForTimeout(300); });
scene('nova-aparelho-ver-tela', async () => { await nav('Nova sessão'); const s = page.getByRole('region', { name: 'Nova sessão' }); await s.getByRole('radio', { name: 'Android' }).check(); await s.getByRole('radio', { name: 'Branch' }).check(); await s.getByLabel('Aparelho', { exact: true }).first().selectOption({ index: 1 }); await page.waitForTimeout(300); });
scene('nova-aparelho-sem-ver-tela', async () => { await nav('Nova sessão'); const s = page.getByRole('region', { name: 'Nova sessão' }); await s.getByRole('radio', { name: 'Android' }).check(); await s.getByRole('radio', { name: 'Branch' }).check(); const select = s.getByLabel('Aparelho', { exact: true }).first(); const labels = await select.locator('option').allTextContents(); await select.selectOption({ label: labels.find(l => l.startsWith('Galaxy')) }); await page.waitForTimeout(300); });
scene('nova-indisponivel', async () => { await nav('Nova sessão'); const s = page.getByRole('region', { name: 'Nova sessão' }); await s.getByLabel('Ambiente', { exact: true }).selectOption('hml').catch(() => {}); await page.waitForTimeout(300); });
scene('nova-instalar-arquivo', async () => { await nav('Nova sessão'); const s = page.getByRole('region', { name: 'Nova sessão' }); await s.getByRole('radio', { name: 'Android' }).check(); await s.getByRole('radio', { name: /Arquivo/ }).check().catch(() => {}); await page.waitForTimeout(300); });
scene('nova-instalar-arquivo-escolhido', async () => { await nav('Nova sessão'); const s = page.getByRole('region', { name: 'Nova sessão' }); await s.getByRole('radio', { name: 'Android' }).check(); await s.getByRole('radio', { name: /Arquivo/ }).check().catch(() => {}); await s.getByRole('button', { name: /Escolher/ }).first().click().catch(() => {}); await page.waitForTimeout(500); });
scene('nova-instalando', async () => { await seed({ installs }); await nav('Nova sessão'); const s = page.getByRole('region', { name: 'Nova sessão' }); await s.getByRole('radio', { name: 'Android' }).check(); await s.getByRole('radio', { name: 'Branch' }).check(); await page.waitForTimeout(400); });

scene('sessoes-lista', async () => { await set({ sessions: [android, web], logs: { [android.id]: logsFor(android.id), [web.id]: logsFor(web.id) } }); await nav('Sessões'); await page.waitForTimeout(600); });
scene('sessoes-so-instalacoes', async () => { await seed({ sessions: [], installs }); await nav('Sessões'); await page.waitForTimeout(600); });
scene('sessoes-vazio', async () => { await set({ sessions: [], installs: [] }); await nav('Sessões'); await page.waitForTimeout(600); });
scene('sessoes-falha-parar', async () => { await set({ sessions: [failedStop, failed], logs: { [failedStop.id]: logsFor(failedStop.id) } }); await nav('Sessões'); await page.waitForTimeout(600); });
scene('sessoes-live-reload', async () => { await set({ sessions: liveStates }); await nav('Sessões'); await page.waitForTimeout(600); });
for (const tab of ['Elementos', 'Armazenamento', 'Desempenho', 'Store']) {
  for (const state of ['ok', 'indisponivel', 'falhou']) {
    scene(`aba-${tab.toLowerCase()}-${state}`, async () => {
      const answers = { ok: { 'inspector.storage': base.inspector['inspector.storage'], 'inspector.performance': metrics, 'inspector.store': { app: { nome: 'loja' } } },
        indisponivel: { 'inspector.storage': { fail: 'INSPECTOR_UNAVAILABLE', reason: 'Este app foi instalado sem Live Reload.' }, 'inspector.performance': { fail: 'INSPECTOR_UNAVAILABLE', reason: 'Este app foi instalado sem Live Reload.' }, 'inspector.store': { fail: 'INSPECTOR_UNAVAILABLE', reason: 'Este app foi instalado sem Live Reload.' } },
        falhou: { 'inspector.storage': { fail: 'INSPECTOR_FAILED', reason: 'A página não respondeu.' }, 'inspector.performance': { fail: 'INSPECTOR_FAILED', reason: 'A página não respondeu.' }, 'inspector.store': { fail: 'INSPECTOR_FAILED', reason: 'A página não respondeu.' } } }[state];
      await set({ sessions: [web], inspector: answers, logs: { [web.id]: logsFor(web.id) } });
      await nav('Sessões');
      await page.getByTestId('inspect').click().catch(() => {});
      await page.getByRole('tab', { name: tab }).click().catch(() => {});
      await page.waitForTimeout(900);
    });
  }
}
scene('instalacoes', async () => { await seed({ sessions: [web], installs }); await nav('Sessões'); await page.waitForTimeout(600); });
scene('liberar-espaco', async () => { await nav('Ajustes'); await page.locator('summary', { hasText: 'Liberar espaço' }).click(); await page.waitForTimeout(600); });
scene('ajustes', async () => { await nav('Ajustes'); await page.waitForTimeout(600); });
scene('projetos', async () => { await nav('Projetos'); await page.waitForTimeout(600); });
for (const tab of ['Visão geral', 'Configuração', 'Variáveis']) scene(`projeto-${tab.toLowerCase().replace(/ /g, '-')}`, async () => { await nav('Projetos'); await page.getByRole('button', { name: 'Abrir loja-app' }).click(); await page.getByRole('tab', { name: tab }).click({ timeout: 5000 }); await page.waitForTimeout(600); });
scene('agentes', async () => { await nav('Agentes'); await page.waitForTimeout(600); });
scene('ajuda', async () => { await nav('Ajuda'); await page.waitForTimeout(800); });
scene('atualizacao-disponivel', async () => { await set({ update: { current: '0.1.21', latest: '0.1.22', notes: 'Correções na instalação e nos logs.', available: true, previous: null } }); await page.reload(); await page.waitForTimeout(800); await nav('Nova sessão'); });
scene('atualizacao-erro', async () => { await set({ update: { current: '0.1.21', latest: '0.1.22', notes: 'Correções.', available: true, previous: '0.1.20' } }); await page.reload(); await page.waitForTimeout(800); await nav('Sessões'); });

for (const [name, run] of scenes) {
  if (only && !name.includes(only)) continue;
  try { await reset(); await page.reload(); await page.waitForTimeout(300); await run(); await shoot(name); console.log('ok', name); if (process.env.PROBE) console.log(JSON.stringify(await page.evaluate(process.env.PROBE))); }
  catch (error) { { console.error('FALHOU', name, String(error.message).split('\n')[0]); await page.screenshot({ path: path.join(out, `erro-${name}.png`) }); } }
}
console.log('OVERFLOW', JSON.stringify(overflow, null, 1));
await app.close();
await server.close();
