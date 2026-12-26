import { test, expect, _electron as electron } from '@playwright/test';
import { createServer } from '../../support/page/renderer.mjs';

test.use({ actionTimeout: 5000 });

const repository = { id: 'app', defaultBranch: 'develop', manifest: { displayName: 'Meu Projeto', stages: { dsv: { name: 'Desenvolvimento' } }, platforms: { web: {}, android: {}, ios: {} }, variants: [] } };
const at = minutes => new Date(Date.UTC(2026, 11, 7, 10, minutes)).toISOString();
const session = (n, fields) => ({ id: `${n}${n}${n}${n}${n}${n}${n}${n}-0000-4000-8000-000000000000`, state: 'STOPPED', repositoryId: 'app', stage: 'dsv', stageName: 'Desenvolvimento', createdAt: at(n), updatedAt: at(n + 1), ...fields });
const sessions = [
  session(1, { platform: 'ios', device: 'iPhone Reneco (Wi-Fi)', sourceMode: 'local', commit: { branch: 'develop' }, commitSha: '71894764acde', appVersion: '8.0.0' }),
  session(2, { platform: 'web', sourceMode: 'ref', ref: 'v2.0.0' }),
  session(3, { platform: 'android', device: 'Pixel 8', sourceMode: 'local', commit: { branch: 'feat/x' }, usedBy: [{ id: 'x', repositoryId: 'app' }] }),
];
const log = (minute, message, severity = 'info') => ({ at: at(minute), state: 'QUEUED', severity, message });
const operation = (n, fields) => ({ id: `${n}${n}${n}${n}${n}${n}${n}${n}-1111-4111-8111-111111111111`, key: 'android:emulator-5554', platform: 'android', device: { id: 'emulator-5554', name: 'Pixel 8' }, state: 'DONE',
  request: { path: `/x/${n}.apk`, device: 'emulator-5554' }, log: [log(n, 'Preparando a instalação.'), log(n + 1, 'Instalando o app em Pixel 8.')], createdAt: at(10 + n), updatedAt: at(11 + n), ...fields });
const branchInstall = operation(4, { kind: 'branch', request: { intent: { repositoryId: 'app', stage: 'dsv', platform: 'android', sourceMode: 'ref', ref: 'develop', device: 'emulator-5554' } },
  source: { kind: 'branch', repositoryId: 'app', stage: 'dsv', ref: 'develop', version: '1.4.2', commit: 'a1b2c3d' } });
const fileInstall = operation(5, { kind: 'file', source: { kind: 'file', name: 'Meu App', appId: 'br.com.exemplo.app', version: '1.4.2' } });
const failedInstall = operation(6, { kind: 'file', state: 'FAILED', error: 'INSTALL_NO_DEVICE', source: { kind: 'file', name: 'app-release.apk', appId: 'br.com.exemplo.app' }, log: [log(16, 'A instalação falhou.', 'error')] });
const runningInstall = operation(7, { kind: 'file', state: 'BUILDING', source: { kind: 'file', name: 'Outro App', appId: 'br.com.exemplo.app', version: '2.0.0' } });

async function open(url, { initialSessions = sessions, operations = [] } = {}) {
  const app = await electron.launch({ args: ['tests/ui/support/windows/blank-window-main.cjs'] });
  const page = await app.firstWindow();
  await page.addInitScript(({ repository, initialSessions, operations }) => {
    window.__calls = []; window.__ops = operations; window.__sessions = initialSessions; window.__listeners = new Set();
    window.__send = payload => { for (const listener of window.__listeners) listener({ event: 'install.state', payload }); };
    window.__change = (id, fields) => { const index = window.__ops.findIndex(item => item.id === id); window.__ops[index] = { ...window.__ops[index], ...fields, updatedAt: new Date().toISOString() }; window.__send(window.__ops[index]); };
    window.runner = {
      on: listener => { window.__listeners.add(listener); return () => window.__listeners.delete(listener); },
      invoke: async (channel, payload) => {
        window.__calls.push({ channel, payload });
        if (channel === 'catalog.list') return [repository];
        if (channel === 'session.list') return window.__sessions;
        if (channel === 'install.list') return { operations: window.__ops };
        if (channel === 'session.remove') { window.__sessions = window.__sessions.filter(item => !payload.sessionIds.includes(item.id)); return { kept: [] }; }
        if (channel === 'install.remove') { const gone = window.__ops.filter(item => payload.operationIds.includes(item.id)).map(item => item.id); window.__ops = window.__ops.filter(item => !gone.includes(item.id)); return { removed: gone, kept: [] }; }
        if (channel === 'install.cancel') { window.__change(payload.operationId, { state: 'CANCELLED' }); return { operation: window.__ops.find(item => item.id === payload.operationId) }; }
        if (channel === 'install.run') {
          const source = window.__ops.find(item => JSON.stringify(item.request) === JSON.stringify(payload))?.source;
          const now = new Date().toISOString();
          const created = { id: 'ffffffff-1111-4111-8111-111111111111', key: 'android:emulator-5554', kind: payload.intent ? 'branch' : 'file', platform: 'android', device: { id: 'emulator-5554', name: 'Pixel 8' }, request: payload, source, state: 'QUEUED',
            log: [{ at: now, state: 'QUEUED', severity: 'info', message: 'Aguardando.' }], createdAt: now, updatedAt: now };
          window.__ops.unshift(created);
          return { operationId: created.id, operation: created };
        }
        if (channel === 'session.rerun') return window.__rerun;
        if (channel === 'logs.query') return [];
        return [];
      },
    };
  }, { repository, initialSessions, operations });
  await page.goto(url);
  await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: 'Sessões' }).click();
  return { app, page };
}

async function withServer(run) {
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  try { await run(server.resolvedUrls.local[0]); } finally { await server.close(); }
}

const showList = page => page.locator('#session-pick').selectOption('__all');
const card = (page, name) => page.getByTestId('session-card').filter({ hasText: name });
const open1 = (page, name) => card(page, name).locator('.session-row').click();
const inSpace = page => page.getByTestId('session-space');
const labels = page => inSpace(page).locator('.session-identity dt').allTextContents();

test('a lista é uma só, com sessões e instalações, e cada linha mostra o que ela é com a mesma tag, no mesmo lugar', async () => {
  await withServer(async url => {
    const { app, page } = await open(url, { operations: [branchInstall, fileInstall, failedInstall] });
    try {
      await showList(page);
      await expect(page.getByTestId('session-card')).toHaveCount(6);
      const kinds = await page.getByTestId('session-card').evaluateAll(nodes => nodes.map(node => [node.dataset.kind, node.querySelector('.session-project .session-kind')?.textContent]));
      expect(kinds.every(([kind, tag]) => kind === tag)).toBe(true);
      expect(kinds.map(([kind]) => kind).sort()).toEqual(['Desenvolver', 'Desenvolver', 'Instalação', 'Instalação', 'Instalação', 'Testar uma branch']);
      const heads = await page.locator('.session-head').first().locator('span').allTextContents();
      expect(heads).toEqual(['Projeto', 'Versão', 'Código', 'Ambiente', 'Aparelho', 'Estado', 'Horário', 'Duração']);
      const local = card(page, 'iPhone Reneco');
      await expect(local.getByTestId('session-row-version')).toHaveText('v8.0.0');
      await expect(local.getByTestId('session-row-code')).toHaveText('develop · 7189476');
      await expect(local.locator('.session-env')).toHaveText('Desenvolvimento');
      const ref = card(page, 'v2.0.0');
      await expect(ref.getByTestId('session-kind')).toHaveText('Testar uma branch');
      await expect(ref.getByTestId('session-row-version')).toHaveText('');
      const branch = card(page, 'a1b2c3d');
      await expect(branch.getByTestId('session-row-version')).toHaveText('v1.4.2');
      await expect(branch.getByTestId('session-row-code')).toHaveText('develop · a1b2c3d');
      await expect(card(page, 'Meu App').getByTestId('session-row-version')).toHaveText('v1.4.2');
      await expect(card(page, 'Meu App').getByTestId('session-row-code')).toHaveText('');
      const none = card(page, 'app-release.apk');
      await expect(none.getByTestId('session-row-version')).toHaveText('');
      await expect(none.getByTestId('session-status')).toHaveText('Falhou');
      // Nenhuma linha junta a identidade com "·": só o código (branch e commit) tem o separador.
      for (const text of await page.getByTestId('session-card').evaluateAll(nodes => nodes.map(node => [...node.querySelectorAll('.session-row > *')].filter(cell => !cell.matches('[data-testid="session-row-code"]')).map(cell => cell.textContent).join('|')))) expect(text).not.toContain('·');
    } finally { await app.close(); }
  });
});

test('a tag de cada combinação real: local com e sem Live Reload, branch e tag, web e aparelho, provedor ligado e instalação', async () => {
  const live = state => ({ liveReload: { state } });
  const cases = [
    ['local com Live Reload', session(1, { platform: 'android', device: 'Pixel A', sourceMode: 'local', ...live('ACTIVE'), state: 'RUNNING', appStatus: 'OPEN' }), 'Desenvolver'],
    ['local sem Live Reload', session(2, { platform: 'ios', device: 'iPhone B', sourceMode: 'local', ...live('UNAVAILABLE') }), 'Desenvolver'],
    ['local na web', session(3, { platform: 'web', sourceMode: 'local' }), 'Desenvolver'],
    ['branch no aparelho', session(4, { platform: 'ios', device: 'iPhone C', sourceMode: 'ref', ref: 'develop' }), 'Testar uma branch'],
    ['tag no navegador', session(5, { platform: 'web', sourceMode: 'ref', ref: 'v1.0.0' }), 'Testar uma branch'],
    ['provedor ligado', session(6, { platform: 'web', sourceMode: 'local', usedBy: [{ id: 'z', repositoryId: 'app' }] }), 'Desenvolver'],
    ['sem modo gravado', session(7, { platform: 'web', state: 'FAILED' }), 'Desenvolver'],
  ];
  await withServer(async url => {
    const { app, page } = await open(url, { initialSessions: cases.map(([, item]) => item), operations: [fileInstall] });
    try {
      await showList(page);
      await expect(page.getByTestId('session-card')).toHaveCount(cases.length + 1);
      for (const [name, item, expected] of cases) {
        const row = page.getByTestId('session-card').filter({ has: page.locator(`time[datetime="${item.createdAt}"]`) });
        await expect(row.getByTestId('session-kind'), name).toHaveText(expected);
      }
      await expect(card(page, 'Meu App').getByTestId('session-kind')).toHaveText('Instalação');
    } finally { await app.close(); }
  });
});

test('o detalhe da sessão mostra os campos com rótulo; o que está vazio não aparece, nem o rótulo', async () => {
  await withServer(async url => {
    const { app, page } = await open(url);
    try {
      await showList(page);
      await open1(page, 'iPhone Reneco');
      expect(await labels(page)).toEqual(['Projeto', 'Versão', 'Código', 'Ambiente', 'Aparelho', 'Tipo']);
      await expect(inSpace(page).getByTestId('fact-project')).toHaveText('Meu Projeto');
      await expect(inSpace(page).getByTestId('session-version')).toHaveText('v8.0.0');
      await expect(inSpace(page).getByTestId('session-code')).toHaveText('develop · 7189476');
      await expect(inSpace(page).getByTestId('fact-stage')).toHaveText('Desenvolvimento');
      await expect(inSpace(page).getByTestId('fact-device')).toHaveText('iPhone Reneco (Wi-Fi)');
      await expect(inSpace(page).getByTestId('session-kind')).toHaveText('Desenvolver');
      await showList(page);
      await open1(page, 'v2.0.0');
      expect(await labels(page)).toEqual(['Projeto', 'Código', 'Ambiente', 'Plataforma', 'Tipo']);
      await expect(inSpace(page).getByTestId('fact-device')).toHaveText('Navegador');
      await expect(inSpace(page).getByTestId('session-kind')).toHaveText('Testar uma branch');
      await expect(inSpace(page).locator('.session-identity')).not.toContainText('·');
    } finally { await app.close(); }
  });
});

test('o campo que não cabe é cortado com reticências e leva o texto inteiro no title, e na janela mínima os campos quebram de linha sem rolar para o lado', async () => {
  const longName = 'iPhone de um nome muito comprido que não cabe em uma coluna estreita da janela (Wi-Fi)';
  await withServer(async url => {
    const { app, page } = await open(url, { initialSessions: [session(1, { platform: 'ios', device: longName, sourceMode: 'local', commit: { branch: 'feat/uma-branch-com-um-nome-bem-comprido-para-testar' }, commitSha: '71894764acde', appVersion: '8.0.0' })] });
    try {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(420, 900));
      await page.setViewportSize({ width: 420, height: 900 });
      await expect(inSpace(page).getByTestId('fact-device')).toHaveAttribute('title', longName);
      const cut = await inSpace(page).getByTestId('fact-device').locator('span').evaluate(node => node.scrollWidth > node.clientWidth && getComputedStyle(node).textOverflow === 'ellipsis');
      expect(cut).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      const tops = await page.locator('.session-fact').evaluateAll(nodes => new Set(nodes.map(node => Math.round(node.getBoundingClientRect().top))).size);
      expect(tops).toBeGreaterThan(1);
    } finally { await app.close(); }
  });
});

test('abrir uma instalação mostra o detalhe da sessão adaptado: campos, estado e só as etapas, sem abas de inspeção', async () => {
  await withServer(async url => {
    const { app, page } = await open(url, { operations: [branchInstall, fileInstall, failedInstall] });
    try {
      await showList(page);
      await open1(page, 'a1b2c3d');
      const space = page.getByTestId('session-space');
      await expect(space).toBeVisible();
      expect(await labels(page)).toEqual(['Projeto', 'Versão', 'Código', 'Ambiente', 'Aparelho', 'Tipo']);
      await expect(inSpace(page).getByTestId('fact-project')).toHaveText('Meu Projeto');
      await expect(inSpace(page).getByTestId('session-version')).toHaveText('v1.4.2');
      await expect(inSpace(page).getByTestId('session-code')).toHaveText('develop · a1b2c3d');
      await expect(inSpace(page).getByTestId('fact-device')).toHaveText('Pixel 8');
      await expect(inSpace(page).getByTestId('session-kind')).toHaveText('Instalação');
      await expect(inSpace(page).getByTestId('session-state')).toHaveText('Concluído');
      await expect(space.getByRole('tab')).toHaveCount(0);
      for (const name of ['Inspetor', 'Rede', 'Console', 'Desempenho', 'Armazenamento', 'Store', 'Ambiente']) await expect(space.getByRole('button', { name })).toHaveCount(0);
      for (const name of ['Parar', 'Capturar', 'Gravar', 'Abrir']) await expect(space.getByRole('button', { name: new RegExp(`^${name}`) })).toHaveCount(0);
      const view = inSpace(page).getByTestId('log-view');
      await expect(view).toContainText('Preparando a instalação.');
      await expect(view).toContainText('Instalando o app em Pixel 8.');
      await expect(view.getByRole('img', { name: 'Info' }).first()).toBeVisible();
      await expect(space.getByRole('button', { name: /^Tentar de novo/ })).toHaveCount(0);
      await expect(space.getByRole('button', { name: /^Excluir/ })).toBeVisible();
      await expect(space.getByRole('button', { name: /^Cancelar/ })).toHaveCount(0);
      // por arquivo: o nome do app é o projeto, a versão é a do pacote e não há branch
      await showList(page);
      await open1(page, 'Meu App');
      expect(await labels(page)).toEqual(['Projeto', 'Versão', 'Aparelho', 'Tipo']);
      await expect(inSpace(page).getByTestId('fact-project')).toHaveText('Meu App');
      await expect(inSpace(page).getByTestId('session-version')).toHaveText('v1.4.2');
      // sem versão no registro: nenhum rótulo órfão, e a falha aparece em destaque
      await showList(page);
      await open1(page, 'app-release.apk');
      expect(await labels(page)).toEqual(['Projeto', 'Aparelho', 'Tipo']);
      await expect(page.getByRole('alert').filter({ hasText: 'Nenhum aparelho disponível' })).toBeVisible();
      await expect(inSpace(page).getByTestId('session-state')).toHaveText('Falhou');
      await expect(space.getByRole('button', { name: /^Tentar de novo/ })).toBeVisible();
      await expect(space.getByRole('button', { name: /^Excluir/ })).toBeVisible();
      await expect(inSpace(page).getByTestId('log-view')).toContainText('A instalação falhou.');
    } finally { await app.close(); }
  });
});

test('as etapas de uma instalação em andamento chegam ao vivo, com horário e severidade', async () => {
  await withServer(async url => {
    const { app, page } = await open(url, { operations: [runningInstall] });
    try {
      await showList(page);
      await open1(page, 'Outro App');
      await expect(inSpace(page).getByTestId('log-view')).toContainText('Instalando o app em Pixel 8.');
      await page.evaluate(() => window.__change(window.__ops[0].id, { state: 'INSTALLING', log: [...window.__ops[0].log, { at: new Date().toISOString(), state: 'INSTALLING', severity: 'warn', message: 'Pixel 8 está bloqueado.' }] }));
      await expect(inSpace(page).getByTestId('log-view')).toContainText('Pixel 8 está bloqueado.');
      await expect(inSpace(page).getByTestId('log-view').getByRole('img', { name: 'Aviso' })).toBeVisible();
      await expect(inSpace(page).getByTestId('log-view').locator('time').last()).toBeVisible();
      expect(await page.evaluate(() => window.__calls.some(call => call.channel === 'logs.query' && call.payload.sessionId === window.__ops[0].id))).toBe(false);
    } finally { await app.close(); }
  });
});

test('Cancelar com a instalação em andamento e Tentar de novo depois: o mesmo pedido, e a nova instalação abre sozinha', async () => {
  await withServer(async url => {
    const { app, page } = await open(url, { operations: [runningInstall] });
    try {
      await showList(page);
      await open1(page, 'Outro App');
      const space = page.getByTestId('session-space');
      await expect(space.getByRole('button', { name: /^Tentar de novo/ })).toHaveCount(0);
      await space.getByRole('button', { name: /^Cancelar/ }).click();
      expect(await page.evaluate(() => window.__calls.find(call => call.channel === 'install.cancel').payload)).toEqual({ operationId: '77777777-1111-4111-8111-111111111111' });
      await expect(inSpace(page).getByTestId('session-state')).toHaveText('Cancelado');
      await expect(space.getByRole('button', { name: /^Cancelar/ })).toHaveCount(0);
      await space.getByRole('button', { name: /^Tentar de novo/ }).click();
      expect(await page.evaluate(() => window.__calls.find(call => call.channel === 'install.run').payload)).toEqual({ path: '/x/7.apk', device: 'emulator-5554' });
      await expect(inSpace(page).getByTestId('session-state')).toHaveText('Aguardando');
      await expect(inSpace(page).getByTestId('session-kind')).toHaveText('Instalação');
    } finally { await app.close(); }
  });
});

test('Excluir pelo detalhe apaga só essa instalação e volta para a lista', async () => {
  await withServer(async url => {
    const { app, page } = await open(url, { operations: [fileInstall] });
    try {
      await showList(page);
      await open1(page, 'Meu App');
      await page.getByTestId('session-space').getByRole('button', { name: /^Excluir/ }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Excluir' }).click();
      expect(await page.evaluate(() => window.__calls.find(call => call.channel === 'install.remove').payload)).toEqual({ operationIds: ['55555555-1111-4111-8111-111111111111'] });
      await expect(page.getByTestId('session-space')).toHaveCount(0);
      await expect(card(page, 'Meu App')).toHaveCount(0);
    } finally { await app.close(); }
  });
});

test('Excluir na lista serve as duas: sessões vão por session.remove, instalações por install.remove, na mesma seleção', async () => {
  await withServer(async url => {
    const { app, page } = await open(url, { initialSessions: [sessions[0]], operations: [branchInstall, runningInstall] });
    try {
      await showList(page);
      await expect(page.getByTestId('session-card')).toHaveCount(3);
      const history = page.locator('details.session-history');
      await expect(history.getByTestId('session-card')).toHaveCount(2);
      await expect(history.getByRole('checkbox', { name: 'Selecionar todas' })).toBeVisible();
      await history.getByRole('checkbox', { name: 'Selecionar todas' }).check();
      await history.getByRole('button', { name: 'Excluir (2)' }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toContainText('Excluir 2 itens?');
      await expect(dialog).toContainText('Os logs e a pasta desta sessão são apagados');
      await expect(dialog).toContainText('O histórico desta instalação é apagado');
      await dialog.getByRole('button', { name: 'Excluir' }).click();
      await expect.poll(() => page.evaluate(() => window.__calls.filter(call => call.channel === 'session.remove' || call.channel === 'install.remove').map(call => [call.channel, call.payload.sessionIds ?? call.payload.operationIds]))).toEqual([
        ['install.remove', ['44444444-1111-4111-8111-111111111111']], ['session.remove', ['11111111-0000-4000-8000-000000000000']]]);
      await expect(page.getByTestId('session-card')).toHaveCount(1);
      await expect(page.getByTestId('session-card').getByTestId('session-kind')).toHaveText('Instalação');
    } finally { await app.close(); }
  });
});

test('Iniciar novamente com uma sessão igual já em andamento abre ela e avisa; uma instalação que chega de fora não muda a seleção', async () => {
  const live = session(8, { platform: 'android', device: 'Pixel 8', sourceMode: 'local', state: 'RUNNING', commit: { branch: 'develop' } });
  await withServer(async url => {
    const { app, page } = await open(url, { initialSessions: [...sessions, live], operations: [branchInstall] });
    try {
      await showList(page);
      await open1(page, 'iPhone Reneco');
      await expect(inSpace(page).getByTestId('fact-device')).toHaveText('iPhone Reneco (Wi-Fi)');
      await page.evaluate(running => { window.__rerun = { started: { id: running, state: 'RUNNING', existing: true } }; }, live.id);
      await inSpace(page).getByRole('button', { name: /^Iniciar novamente/ }).click();
      await expect(inSpace(page).getByTestId('fact-device')).toHaveText('Pixel 8');
      await expect(page.getByText('Já havia uma sessão igual em andamento: abri ela em vez de começar outra.')).toBeVisible();
      // Uma instalação iniciada fora desta janela (o Claude, pelo MCP) aparece na lista, e a seleção fica onde está.
      await page.evaluate(op => { window.__ops.unshift(op); window.__send(op); }, runningInstall);
      await expect(page.locator('#session-pick option', { hasText: 'Outro App' })).toHaveCount(1);
      await expect(inSpace(page).getByTestId('session-kind')).toHaveText('Desenvolver');
      await expect(inSpace(page).getByTestId('fact-device')).toHaveText('Pixel 8');
    } finally { await app.close(); }
  });
});

test('no detalhe, cada campo da identificação fica na mesma linha dos outros: rótulo e valor alinhados, a tag de tipo inclusive', async () => {
  await withServer(async url => {
    const { app, page } = await open(url);
    try {
      await showList(page);
      await open1(page, 'v2.0.0');
      const boxes = await inSpace(page).locator('.session-fact').evaluateAll(nodes => nodes.map(node => {
        const [dt, dd] = [node.querySelector('dt'), node.querySelector('dd')].map(item => item.getBoundingClientRect());
        const text = node.querySelector('dd > span:last-child').getBoundingClientRect();
        return { label: node.querySelector('dt').textContent, dt: Math.round(dt.top), dd: Math.round(dd.top), height: Math.round(dd.height), center: Math.round(text.top + text.height / 2), left: Math.round(text.left - dt.left) };
      }));
      const row = boxes.filter(box => box.dt === boxes[0].dt);
      expect(row.length).toBeGreaterThan(3);
      expect(new Set(row.map(box => box.dd)).size).toBe(1);
      expect(new Set(row.map(box => box.height)).size).toBe(1);
      expect(new Set(row.map(box => box.center)).size).toBe(1);
      for (const box of boxes.filter(item => !['Plataforma', 'Aparelho'].includes(item.label))) expect(box.left).toBe(0);
    } finally { await app.close(); }
  });
});
