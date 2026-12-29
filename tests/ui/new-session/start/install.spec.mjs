import { test, expect, _electron as electron } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { createServer } from '../../support/page/renderer.mjs';

test.use({ actionTimeout: 5000 });

const repository = { id: 'app', defaultBranch: 'develop', manifest: { displayName: 'App', stages: { dsv: {} }, platforms: { web: {}, android: {} }, variants: [] } };
const refs = { current: { name: 'develop', subject: 'junta a release', committedAt: new Date().toISOString(), unpushed: false }, branches: [{ name: 'develop', subject: 'junta a release', committedAt: new Date().toISOString(), unpushed: false }], tags: [] };
const device = { id: 'emulator-5554', name: 'Pixel 8', state: 'ATTACHED' };

const second = { id: 'emulator-5556', name: 'Tablet 10', state: 'ATTACHED' };

async function open(url, { repo = repository, check = { platform: 'android', kind: 'apk', appId: 'br.com.exemplo.app', name: 'app.apk', problem: null }, picked = '/Users/pessoa/Downloads/app.apk', devices = [device, second], listFails = false } = {}) {
  const app = await electron.launch({ args: ['tests/ui/support/windows/blank-window-main.cjs'] });
  const page = await app.firstWindow();
  await page.addInitScript(({ repository, refs, devices, check, picked, listFails }) => {
    window.__calls = [];
    window.__ops = [];
    window.__listeners = new Set();
    window.__listFails = listFails;
    window.__send = payload => { for (const listener of window.__listeners) listener({ event: 'install.state', payload }); };
    window.__change = (id, fields) => {
      const index = window.__ops.findIndex(item => item.id === id);
      window.__ops[index] = { ...window.__ops[index], ...fields, updatedAt: new Date().toISOString() };
      window.__send(window.__ops[index]);
    };
    window.runner = {
      on: listener => { window.__listeners.add(listener); return () => window.__listeners.delete(listener); },
      invoke: async (channel, payload) => {
        window.__calls.push({ channel, payload });
        if (channel === 'catalog.list') return [repository];
        if (channel === 'git.branches') return payload.resolve ? { resolved: refs.branches[0] } : refs;
        if (channel === 'session.options') return { stages: { dsv: {} }, platforms: repository.manifest.platforms, variants: [], contract: { names: { environments: {}, variants: {} }, availability: { '': { dsv: Object.fromEntries(Object.keys(repository.manifest.platforms).map(name => [name, { available: true }])) } }, requires: [{ name: 'api' }] } };
        if (channel === 'devices.list') { if (window.__listFails) throw new Error(typeof window.__listFails === 'string' ? JSON.stringify({ code: window.__listFails, prerequisites: [] }) : 'falhou'); return devices; }
        if (channel === 'files.pick') return { paths: [picked] };
        if (channel === 'devices.models') return { models: [{ id: 'pixel_9', name: 'Pixel 9', family: 'Pixel', systems: ['img'] }], systems: [{ id: 'img', name: 'Android 15 (API 35) · Google APIs' }] };
        if (channel === 'devices.create') { devices.push({ id: 'avd:criado', name: 'criado', state: 'BOOTABLE', created: true }); return { id: 'avd:criado', name: 'criado' }; }
        if (channel === 'install.check') {
          const wait = window.__checkDelays?.[payload.device];
          if (wait) await new Promise(resolve => setTimeout(resolve, wait));
          return window.__checks?.[payload.device] ?? check;
        }
        if (channel === 'install.list') return { operations: window.__staleList ?? window.__ops };
        if (channel === 'install.run') {
          const id = `00000000-0000-4000-8000-${String(window.__ops.length + 1).padStart(12, '0')}`;
          const target = devices.find(item => item.id === (payload.device ?? payload.intent.device)) ?? devices[0];
          const now = new Date().toISOString();
          const operation = { id, key: `android:${target.id}`, kind: payload.intent ? 'branch' : 'file', platform: 'android', device: { id: target.id, name: target.name }, request: payload, state: 'QUEUED', log: [{ at: now, state: 'QUEUED', severity: 'info', message: 'Aguardando.' }], createdAt: now, updatedAt: now,
            source: payload.intent ? { kind: 'branch', repositoryId: payload.intent.repositoryId, stage: payload.intent.stage, ref: payload.intent.ref } : { kind: 'file', name: check.name, appId: 'br.com.exemplo.app' } };
          window.__ops.unshift(operation);
          return { operationId: id, operation };
        }
        if (channel === 'install.remove') { const gone = window.__ops.filter(item => payload.operationIds.includes(item.id) && ['DONE', 'FAILED', 'CANCELLED', 'UNKNOWN'].includes(item.state)).map(item => item.id); window.__ops = window.__ops.filter(item => !gone.includes(item.id)); return { removed: gone, kept: [] }; }
        if (channel === 'install.cancel') { window.__change(payload.operationId, { state: 'CANCELLED' }); return { operation: window.__ops.find(item => item.id === payload.operationId) }; }
        if (channel === 'session.list') return window.__sessions ?? [];
        if (channel === 'session.match') return { running: window.__matchSession ? { id: window.__matchSession } : null };
        if (channel === 'session.plan') return { status: 'READY', items: [], planDigest: 'd'.repeat(64) };
        if (channel === 'session.start') { window.__started = payload; return { id: 'eeeeeeee-0000-4000-8000-000000000000', state: 'STARTING' }; }
        if (channel === 'install.match') {
          window.__matchCalls = (window.__matchCalls ?? 0) + 1;
          if (window.__matchDelay) await new Promise(resolve => setTimeout(resolve, window.__matchDelay));
          const target = devices.find(item => item.id === (payload.device ?? payload.intent?.device)) ?? devices[0];
          return { key: `android:${target.id}`, kind: payload.intent ? 'branch' : 'file', request: payload };
        }
        return [];
      },
    };
  }, { repository: repo, refs, devices, check, picked, listFails });
  await page.goto(url);
  await page.getByRole('button', { name: 'Nova sessão' }).click();
  return { app, page, section: page.getByRole('region', { name: 'Nova sessão' }) };
}

async function withServer(run) {
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  try { await run(server.resolvedUrls.local[0]); } finally { await server.close(); }
}

test('Instalar o app no Android troca Iniciar sessão por Instalar no aparelho; Desenvolver explica que depende do Runner', async () => {
  await withServer(async url => {
    const { app, page, section } = await open(url);
    try {
      await expect(section.getByRole('group', { name: 'Instalar arquivo' })).toHaveCount(0);
      await section.getByRole('radio', { name: 'Android' }).check();
      await expect(section.getByRole('button', { name: 'Instalar no aparelho' })).toHaveCount(0);
      await expect(section.getByTestId('summary-text')).toHaveText('O app precisa do Runner aberto.');
      await section.getByRole('radio', { name: 'Instalar o app' }).check();
      await expect(section.getByTestId('summary-text')).not.toContainText('precisa do Runner aberto');
      const install = section.getByRole('button', { name: 'Instalar no aparelho' });
      await expect(install).toBeEnabled();
      await install.click();
      await expect(page.getByTestId('session-space')).toBeVisible();
      await expect(page.getByTestId('session-space').getByTestId('session-kind')).toHaveText('Instalação');
      await expect(page.getByTestId('session-state')).toHaveText('Aguardando');
      await goTo(page, 'Nova sessão');
      await expect(section.getByText(/App: aguardando em Pixel 8/)).toBeVisible();
      await expect(section.getByRole('button', { name: /^Instalando…/ })).toBeDisabled();
      await page.evaluate(() => window.__change(window.__ops[0].id, { state: 'DONE', installed: { appId: 'br.com.exemplo.app' } }));
      await expect(section.getByText('App instalado em Pixel 8. Funciona sem o Runner.')).toBeVisible();
      await expect(section.getByRole('button', { name: 'Instalar de novo' })).toBeEnabled();
      const sent = await page.evaluate(() => window.__calls.find(call => call.channel === 'install.run').payload);
      expect(sent.intent).toMatchObject({ repositoryId: 'app', stage: 'dsv', platform: 'android', sourceMode: 'ref', ref: 'develop' });
      expect(sent.intent.links).toBeUndefined();
      expect(sent.planDigest).toBeUndefined();
    } finally { await app.close(); }
  });
});

test('recarregar a lista com uma cópia antiga não desfaz o que um evento mais novo já mostrou', async () => {
  await withServer(async url => {
    const { app, page, section } = await open(url);
    try {
      await section.getByRole('radio', { name: 'Android' }).check();
      await installApp(section, 'De uma branch');
      await section.getByRole('button', { name: 'Instalar no aparelho' }).click();
      await goTo(page, 'Nova sessão');
      await expect(section.getByText(/App: aguardando em Pixel 8/)).toBeVisible();
      await page.evaluate(() => { window.__staleList = JSON.parse(JSON.stringify(window.__ops)); });
      await page.evaluate(() => window.__change(window.__ops[0].id, { state: 'DONE', installed: { appId: 'br.com.exemplo.app' } }));
      await expect(section.getByText('App instalado em Pixel 8. Funciona sem o Runner.')).toBeVisible();
      await page.evaluate(() => { for (const listener of window.__listeners) listener({ event: 'core.restarted' }); });
      await expect.poll(() => page.evaluate(() => window.__calls.filter(call => call.channel === 'install.list').length)).toBeGreaterThan(1);
      await expect(section.getByText('App instalado em Pixel 8. Funciona sem o Runner.')).toBeVisible();
    } finally { await app.close(); }
  });
});

const installApp = async (section, origin) => {
  await section.getByRole('radio', { name: 'Instalar o app' }).check();
  await section.getByRole('radio', { name: origin }).check();
};
const goTo = (page, name) => page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name }).click();
const showList = page => page.locator('#session-pick').selectOption('__all');
const cards = page => page.getByTestId('session-card');
const branchInstall = async (section, deviceName) => {
  await goTo(section.page(), 'Nova sessão');
  await section.getByRole('radio', { name: 'Android' }).check();
  await installApp(section, 'De uma branch');
  await section.getByLabel('Aparelho', { exact: true }).first().selectOption({ label: deviceName });
  await section.getByRole('button', { name: 'Instalar no aparelho' }).click();
};

test('duas instalações em aparelhos diferentes andam juntas, sem bloquear o botão, e cada uma mostra a sua etapa', async () => {
  await withServer(async url => {
    const { app, page, section } = await open(url);
    try {
      await branchInstall(section, 'Pixel 8 (ligado)');
      await goTo(page, 'Nova sessão');
      await expect(section.getByRole('button', { name: /^Instalando…/ })).toBeDisabled();
      await branchInstall(section, 'Tablet 10 (ligado)');
      await expect.poll(() => page.evaluate(() => window.__calls.filter(call => call.channel === 'install.run').map(call => call.payload.intent.device))).toEqual(['emulator-5554', 'emulator-5556']);
      const [tablet, pixel] = await page.evaluate(() => window.__ops.map(item => item.id));
      await page.evaluate(([pixelId, tabletId]) => { window.__change(pixelId, { state: 'BUILDING' }); window.__change(tabletId, { state: 'INSTALLING' }); }, [pixel, tablet]);
      await showList(page);
      await expect(cards(page)).toHaveCount(2);
      await expect(cards(page).filter({ hasText: 'Tablet 10' }).getByTestId('session-status')).toHaveText('Instalando');
      await expect(cards(page).filter({ hasText: 'Pixel 8' }).getByTestId('session-status')).toHaveText('Gerando');
      await expect(cards(page).filter({ hasText: 'Pixel 8' })).toContainText('App');
      await expect(cards(page).filter({ hasText: 'Pixel 8' })).toContainText('develop');
      await expect(cards(page).filter({ hasText: 'Pixel 8' }).getByTestId('session-kind')).toHaveText('Instalação');
    } finally { await app.close(); }
  });
});

test('concluído com aviso e falha de limpeza mostra os dois, sem dizer que o app funciona', async () => {
  await withServer(async url => {
    const { app, page, section } = await open(url);
    try {
      await branchInstall(section, 'Pixel 8 (ligado)');
      await page.evaluate(() => window.__change(window.__ops[0].id, { state: 'DONE', warning: 'INSTALL_NOT_OPENED', cleanupFailed: true }));
      await expect(page.getByRole('alert').or(page.getByRole('status')).filter({ hasText: 'não abriu' })).toBeVisible();
      await goTo(page, 'Nova sessão');
      const result = section.getByText(/App instalado em Pixel 8\./);
      await expect(result).toContainText('não abriu');
      await expect(result).toContainText('limpar os arquivos temporários');
      await expect(result).not.toContainText('instalado e funciona');
    } finally { await app.close(); }
  });
});

test('o resultado persiste ao navegar, é o da lista e não aparece em outra escolha; concluído com aviso diz que o app abriu e fechou', async () => {
  await withServer(async url => {
    const { app, page, section } = await open(url);
    try {
      await branchInstall(section, 'Pixel 8 (ligado)');
      await page.evaluate(() => window.__change(window.__ops[0].id, { state: 'DONE', warning: 'INSTALL_OPENED_AND_CLOSED' }));
      await expect(page.getByTestId('session-state')).toHaveText('Concluído');
      await expect(page.getByText('Nenhuma sessão ainda')).toHaveCount(0);
      await expect(page.getByTestId('session-space')).toContainText('abriu e fechou');
      await expect(page.getByTestId('log-view')).toContainText('Aguardando.');
      await goTo(page, 'Nova sessão');
      await expect(section.getByText(/App instalado em Pixel 8\./)).toBeVisible();
      await section.getByRole('radio', { name: 'Navegador' }).check();
      await expect(section.getByText(/App instalado em Pixel 8\./)).toHaveCount(0);
      await section.getByRole('radio', { name: 'Android' }).check();
      await section.getByRole('radio', { name: 'Desenvolver' }).check();
      await expect(section.getByText(/App instalado em Pixel 8\./)).toHaveCount(0);
    } finally { await app.close(); }
  });
});

test('falhou: mostra o motivo e Tentar de novo repete o mesmo pedido; cancelar só aparece enquanto ainda não chegou ao aparelho', async () => {
  await withServer(async url => {
    const { app, page, section } = await open(url);
    try {
      await branchInstall(section, 'Pixel 8 (ligado)');
      await page.evaluate(() => window.__change(window.__ops[0].id, { state: 'FAILED', error: 'INSTALL_NO_DEVICE' }));
      const space = page.getByTestId('session-space');
      await expect(space.getByRole('alert')).toContainText('Nenhum aparelho disponível');
      await expect(space.getByRole('button', { name: /^Cancelar/ })).toHaveCount(0);
      await space.getByRole('button', { name: /^Tentar de novo/ }).click();
      await expect(page.getByTestId('session-state')).toHaveText('Aguardando');
      const [first, retried] = await page.evaluate(() => window.__calls.filter(call => call.channel === 'install.run').map(call => call.payload));
      expect(retried).toEqual(first);
      await page.evaluate(() => window.__change(window.__ops[0].id, { state: 'INSTALLING' }));
      await expect(space.getByRole('button', { name: /^Cancelar/ })).toHaveCount(0);
      await expect(space.getByRole('button', { name: /^Tentar de novo/ })).toHaveCount(0);
      await page.evaluate(() => window.__change(window.__ops[0].id, { state: 'BUILDING' }));
      await space.getByRole('button', { name: /^Cancelar/ }).click();
      await expect(page.getByTestId('session-state')).toHaveText('Cancelado');
      expect(await page.evaluate(() => window.__calls.find(call => call.channel === 'install.cancel').payload)).toEqual({ operationId: await page.evaluate(() => window.__ops[0].id) });
    } finally { await app.close(); }
  });
});

test('Excluir na lista: seleção como em Sessões, apaga só as encerradas e a em andamento nem tem caixa de seleção', async () => {
  await withServer(async url => {
    const { app, page, section } = await open(url);
    try {
      await branchInstall(section, 'Pixel 8 (ligado)');
      await page.evaluate(() => window.__change(window.__ops[0].id, { state: 'FAILED', error: 'INSTALL_NO_DEVICE' }));
      await page.getByTestId('session-space').getByRole('button', { name: /^Tentar de novo/ }).click();
      await showList(page);
      await expect(cards(page)).toHaveCount(2);
      await expect(cards(page).getByRole('checkbox')).toHaveCount(1);
      await expect(page.getByRole('button', { name: /^Excluir \(/ })).toHaveCount(0);
      await page.getByRole('checkbox', { name: 'Selecionar todas' }).check();
      await page.getByRole('button', { name: 'Excluir (1)' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Excluir' }).click();
      await expect(cards(page)).toHaveCount(1);
      await expect(cards(page).getByTestId('session-status')).toHaveText('Aguardando');
      const sent = await page.evaluate(() => window.__calls.find(call => call.channel === 'install.remove').payload.operationIds);
      expect(sent).toHaveLength(1);
    } finally { await app.close(); }
  });
});

test('uma leitura da lista que já estava a caminho não traz de volta a instalação excluída', async () => {
  await withServer(async url => {
    const { app, page, section } = await open(url);
    try {
      await branchInstall(section, 'Pixel 8 (ligado)');
      await page.evaluate(() => window.__change(window.__ops[0].id, { state: 'FAILED', error: 'INSTALL_NO_DEVICE' }));
      await showList(page);
      await expect(cards(page)).toHaveCount(1);
      await page.evaluate(() => { window.__staleList = window.__ops.map(item => ({ ...item })); });
      await page.getByRole('checkbox', { name: 'Selecionar todas' }).check();
      await page.getByRole('button', { name: 'Excluir (1)' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Excluir' }).click();
      await expect(cards(page)).toHaveCount(0);
      await page.evaluate(() => { for (const listener of window.__listeners) listener({ event: 'core.restarted' }); });
      await expect.poll(() => page.evaluate(() => window.__calls.filter(call => call.channel === 'install.list').length)).toBeGreaterThan(1);
      await expect(cards(page)).toHaveCount(0);
    } finally { await app.close(); }
  });
});

test('erro ao listar os aparelhos aparece como erro, não como "nenhum aparelho", e Tentar de novo lê de novo', async () => {
  await withServer(async url => {
    const { app, page, section } = await open(url, { listFails: true });
    try {
      await section.getByRole('radio', { name: 'Android' }).check();
      await expect(section.getByRole('alert').filter({ hasText: 'O Runner não conseguiu listar os aparelhos.' })).toBeVisible();
      await expect(section.getByText('Nenhum aparelho conectado')).toHaveCount(0);
      await page.evaluate(() => { window.__listFails = false; });
      await section.getByRole('button', { name: 'Tentar de novo' }).click();
      await expect(section.getByRole('alert').filter({ hasText: 'O Runner não conseguiu listar os aparelhos.' })).toHaveCount(0);
      await expect(section.getByLabel('Aparelho', { exact: true }).first()).toBeVisible();
    } finally { await app.close(); }
  });
});

test('a Nova sessão diz o que acontece antes de iniciar, em uma frase do resumo; o aparelho aparece por evento', async () => {
  await withServer(async url => {
    const { app, page, section } = await open(url);
    try {
      await section.getByRole('radio', { name: 'Android' }).check();
      await section.getByRole('radio', { name: 'Testar uma branch' }).check();
      await expect(section.getByRole('complementary', { name: 'Resumo' })).toContainText('Pixel 8');
      await expect(section.getByTestId('summary-text')).toHaveText('O app precisa do Runner aberto.');
      await expect(section.getByTestId('start-effect')).toHaveText('Substitui o app que já estiver no aparelho.');
      await expect(section.getByTestId('summary-text')).not.toContainText('Substitui o app');
      await section.getByRole('radio', { name: 'Desenvolver' }).check();
      await expect(section.getByTestId('summary-text')).toHaveText('O app precisa do Runner aberto.');
      const before = await page.evaluate(() => window.__calls.filter(call => call.channel === 'devices.list').length);
      await page.evaluate(() => { for (const listener of window.__listeners) listener({ event: 'devices.changed' }); });
      await expect.poll(() => page.evaluate(() => window.__calls.filter(call => call.channel === 'devices.list').length)).toBeGreaterThan(before);
      expect(await page.evaluate(() => window.__calls.some(call => call.channel === 'devices.watch' && call.payload.on === true))).toBe(true);
    } finally { await app.close(); }
  });
});

test('Instalar arquivo: confere a compatibilidade com o aparelho antes de oferecer Instalar', async () => {
  await withServer(async url => {
    const { app, page, section } = await open(url, { check: { platform: 'android', kind: 'apk', appId: 'br.com.exemplo.app', name: 'app.apk', problem: 'INSTALL_ARCH_INCOMPATIBLE' } });
    try {
      await section.getByRole('radio', { name: 'Android' }).check();
      await installApp(section, 'De um arquivo');
      await section.getByRole('button', { name: 'Escolher arquivo…' }).click();
      expect(await page.evaluate(() => window.__calls.find(call => call.channel === 'files.pick').payload)).toEqual({ kind: 'file', extensions: ['apk', 'ipa', 'app'] });
      await expect(section.getByText('app.apk', { exact: true })).toBeVisible();
      await section.getByLabel('Aparelho', { exact: true }).last().selectOption('emulator-5554');
      await expect(section.getByRole('alert').filter({ hasText: 'não tem código para o processador deste aparelho' })).toBeVisible();
      await expect(section.getByRole('button', { name: 'Instalar no aparelho' })).toBeDisabled();
      expect(await page.evaluate(() => window.__calls.some(call => call.channel === 'install.run'))).toBe(false);
    } finally { await app.close(); }
  });
});

test('Instalar arquivo: Criar aparelho cria o aparelho, escolhe e confere o arquivo com ele', async () => {
  await withServer(async url => {
    const { app, page, section } = await open(url, { devices: [device, second] });
    try {
      await section.getByRole('radio', { name: 'Android' }).check();
      await installApp(section, 'De um arquivo');
      await section.getByRole('button', { name: 'Escolher arquivo…' }).click();
      await section.getByRole('button', { name: 'Criar aparelho' }).click();
      await page.getByRole('dialog', { name: 'Criar aparelho' }).getByRole('button', { name: 'Criar aparelho' }).click();
      await expect(section.getByLabel('Aparelho', { exact: true }).last()).toHaveValue('avd:criado');
      expect(await page.evaluate(() => window.__calls.filter(call => call.channel === 'devices.create').map(call => call.payload))).toEqual([{ platform: 'android', model: 'pixel_9', system: 'img' }]);
      await expect.poll(() => page.evaluate(() => window.__calls.filter(call => call.channel === 'install.check').at(-1)?.payload.device)).toBe('avd:criado');
    } finally { await app.close(); }
  });
});

test('Instalar arquivo: o único aparelho usável já vem escolhido, e com vários a pessoa escolhe', async () => {
  await withServer(async url => {
    const only = await open(url, { devices: [device, { id: 'tablet', name: 'Tablet', state: 'UNAUTHORIZED' }] });
    try {
      await only.section.getByRole('radio', { name: 'Android' }).check();
      await installApp(only.section, 'De um arquivo');
      await only.section.getByRole('button', { name: 'Escolher arquivo…' }).click();
      await expect(only.section.locator('#install-file-device')).toHaveValue('emulator-5554');
      await expect(only.section.getByRole('button', { name: 'Instalar no aparelho' })).toBeEnabled();
    } finally { await only.app.close(); }
    const several = await open(url);
    try {
      await several.section.getByRole('radio', { name: 'Android' }).check();
      await installApp(several.section, 'De um arquivo');
      await several.section.getByRole('button', { name: 'Escolher arquivo…' }).click();
      await expect(several.section.locator('#install-file-device')).toHaveValue('');
    } finally { await several.app.close(); }
  });
});

test('Instalar arquivo: um arquivo do outro sistema troca a plataforma em vez de dar erro', async () => {
  test.skip(process.platform !== 'darwin', 'só no macOS: a tela oferece o iPhone');
  await withServer(async url => {
    const both = { ...repository, manifest: { ...repository.manifest, platforms: { web: {}, android: {}, ios: {} } } };
    const { app, section } = await open(url, { repo: both, picked: '/Users/pessoa/Downloads/app.ipa' });
    try {
      await section.getByRole('radio', { name: 'Android' }).check();
      await installApp(section, 'De um arquivo');
      await section.getByRole('button', { name: 'Escolher arquivo…' }).click();
      await expect(section.getByRole('radio', { name: 'iPhone' })).toBeChecked();
      await expect(section.getByText('app.ipa', { exact: true })).toBeVisible();
      await expect(section.getByRole('alert').filter({ hasText: 'Escolha' })).toHaveCount(0);
    } finally { await app.close(); }
  });
});

test('no navegador, "Instalar o app" diz por que não está disponível; com vários aparelhos, Automático diz qual vai usar', async () => {
  test.skip(process.platform !== 'darwin', 'só no macOS: a tela oferece o iPhone');
  await withServer(async url => {
    const { app, section } = await open(url);
    try {
      await expect(section.getByText('Escolha Android ou iPhone.')).toBeVisible();
      await section.getByRole('radio', { name: 'Android' }).check();
      await expect(section.locator('#new-session-device option[value=""]')).toHaveText('Automático (Pixel 8)');
    } finally { await app.close(); }
  });
});

test('Instalar arquivo compatível instala no aparelho escolhido e diz que funciona sem o Runner', async () => {
  await withServer(async url => {
    const { app, page, section } = await open(url);
    try {
      await section.getByRole('radio', { name: 'Android' }).check();
      await installApp(section, 'De um arquivo');
      await section.getByRole('button', { name: 'Escolher arquivo…' }).click();
      await section.getByLabel('Aparelho', { exact: true }).last().selectOption('emulator-5554');
      await section.getByRole('button', { name: 'Instalar no aparelho' }).click();
      await expect(page.getByTestId('session-space')).toBeVisible();
      await goTo(page, 'Nova sessão');
      await expect(section.getByText(/app\.apk: aguardando em Pixel 8/)).toBeVisible();
      await page.evaluate(() => window.__change(window.__ops[0].id, { state: 'DONE' }));
      await expect(section.getByText('app.apk instalado em Pixel 8. Funciona sem o Runner.')).toBeVisible();
      expect(await page.evaluate(() => window.__calls.find(call => call.channel === 'install.run').payload)).toEqual({ path: '/Users/pessoa/Downloads/app.apk', device: 'emulator-5554' });
    } finally { await app.close(); }
  });
});

test('aparelho sem conexão aparece com o motivo e não pode ser escolhido, nas duas listas', async () => {
  await withServer(async url => {
    const { app, section } = await open(url, { devices: [device, { id: 'iphone:0000', name: 'iPhone de Ana (Wi-Fi)', state: 'UNAVAILABLE' }] });
    try {
      await section.getByRole('radio', { name: 'Android' }).check();
      const offline = section.locator('#new-session-device option', { hasText: 'iPhone de Ana (Wi-Fi) (sem conexão)' });
      await expect(offline).toBeDisabled();
      await expect(section.locator('#new-session-device option', { hasText: 'Pixel 8 (ligado)' })).toBeEnabled();
      await installApp(section, 'De um arquivo');
      await section.getByRole('button', { name: 'Escolher arquivo…' }).click();
      await expect(section.locator('#install-file-device option', { hasText: '(sem conexão)' })).toBeDisabled();
    } finally { await app.close(); }
  });
});

test('celular Android que o adb não deixa usar aparece com o motivo curto e não pode ser escolhido, nas duas listas', async () => {
  await withServer(async url => {
    const { app, section } = await open(url, { devices: [device,
      { id: 'RF8N9', name: 'Galaxy S21', state: 'UNAUTHORIZED', physical: true }, { id: '0123ABC', name: 'Pixel 7', state: 'OFFLINE', physical: true }] });
    try {
      await section.getByRole('radio', { name: 'Android' }).check();
      const unauthorized = section.locator('#new-session-device option', { hasText: 'Galaxy S21 (toque em Permitir no celular)' });
      await expect(unauthorized).toBeDisabled();
      await expect(section.locator('#new-session-device option', { hasText: 'Pixel 7 (sem conexão)' })).toBeDisabled();
      await expect(section.locator('#new-session-device option', { hasText: 'Pixel 8 (ligado)' })).toBeEnabled();
      await installApp(section, 'De um arquivo');
      await section.getByRole('button', { name: 'Escolher arquivo…' }).click();
      await expect(section.locator('#install-file-device option', { hasText: '(toque em Permitir no celular)' })).toBeDisabled();
      await expect(section.locator('#install-file-device option', { hasText: 'Pixel 7 (sem conexão)' })).toBeDisabled();
    } finally { await app.close(); }
  });
});

test('arquivo que não é da plataforma escolhida é recusado sem listar aparelhos', async () => {
  await withServer(async url => {
    const { app, page, section } = await open(url, { picked: '/Users/pessoa/Downloads/app.aab' });
    try {
      await section.getByRole('radio', { name: 'Android' }).check();
      await installApp(section, 'De um arquivo');
      await section.getByRole('button', { name: 'Escolher arquivo…' }).click();
      await expect(section.getByRole('alert').filter({ hasText: 'Escolha um .apk.' })).toBeVisible();
      await expect(section.getByRole('group', { name: 'Instalar arquivo' }).getByLabel('Aparelho')).toHaveCount(0);
    } finally { await app.close(); }
  });
});

test('prints da tela de instalar em 420 e 1280, claro e escuro', async () => {
  const output = path.resolve('.godmode/runs/m4/instalar');
  await mkdir(output, { recursive: true });
  await withServer(async url => {
    const { app, page, section } = await open(url);
    try {
      await section.getByRole('radio', { name: 'Android' }).check();
      await installApp(section, 'De um arquivo');
      await section.getByRole('button', { name: 'Escolher arquivo…' }).click();
      await section.getByLabel('Aparelho', { exact: true }).last().selectOption('emulator-5554');
      await section.getByRole('button', { name: 'Instalar no aparelho' }).click();
      await goTo(page, 'Nova sessão');
      await page.evaluate(() => window.__change(window.__ops[0].id, { state: 'DONE', warning: 'INSTALL_OPENED_AND_CLOSED' }));
      await expect(section.getByText('app.apk instalado em Pixel 8. Funciona sem o Runner.')).toBeVisible();
      for (const theme of ['light', 'dark']) {
        await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
        for (const width of [420, 1280]) {
          await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(size, 1000), width);
          await page.setViewportSize({ width, height: 1000 });
          await page.screenshot({ path: path.join(output, `instalar-${theme}-${width}.png`), fullPage: true });
        }
      }
    } finally { await app.close(); }
  });
});

test('instalar com as mesmas escolhas de uma em andamento: botão Instalando… desabilitado e o aviso leva a ela; outro aparelho instala em paralelo e o mesmo aparelho espera na fila', async () => {
  await withServer(async url => {
    const { app, page, section } = await open(url);
    try {
      await branchInstall(section, 'Pixel 8 (ligado)');
      await goTo(page, 'Nova sessão');
      const button = section.getByRole('button', { name: /^Instalando…/ });
      await expect(button).toBeDisabled();
      await expect(section.getByRole('button', { name: 'Instalar no aparelho' })).toHaveCount(0);
      await expect(section.getByRole('button', { name: 'Ver em Sessões' })).toBeVisible();
      await section.getByRole('button', { name: 'Ver em Sessões' }).click();
      await expect(page.getByTestId('session-space')).toBeVisible();
      await expect(page.getByTestId('session-space').getByTestId('session-kind')).toHaveText('Instalação');
      expect(await page.evaluate(() => window.__calls.filter(call => call.channel === 'install.run').length)).toBe(1);
      // outro aparelho: o botão volta e a instalação anda em paralelo
      await goTo(page, 'Nova sessão');
      await section.getByLabel('Aparelho', { exact: true }).first().selectOption({ label: 'Tablet 10 (ligado)' });
      const install = section.getByRole('button', { name: 'Instalar no aparelho' });
      await expect(install).toBeEnabled();
      await install.click();
      await expect.poll(() => page.evaluate(() => window.__calls.filter(call => call.channel === 'install.run').map(call => call.payload.intent.device))).toEqual(['emulator-5554', 'emulator-5556']);
    } finally { await app.close(); }
  });
});

test('depois que a última instalação idêntica terminou o botão vira Instalar de novo, e reinstalar cria outra e abre o detalhe dela', async () => {
  await withServer(async url => {
    const { app, page, section } = await open(url);
    try {
      await branchInstall(section, 'Pixel 8 (ligado)');
      await page.evaluate(() => window.__change(window.__ops[0].id, { state: 'DONE', installed: { appId: 'br.com.exemplo.app' } }));
      await goTo(page, 'Nova sessão');
      const again = section.getByRole('button', { name: 'Instalar de novo' });
      await expect(again).toBeEnabled();
      await again.click();
      await expect(page.getByTestId('session-space')).toBeVisible();
      await expect(page.getByTestId('session-state')).toHaveText('Aguardando');
      expect(await page.evaluate(() => window.__calls.filter(call => call.channel === 'install.run').length)).toBe(2);
      expect(await page.evaluate(() => new Set(window.__ops.map(item => item.id)).size)).toBe(2);
    } finally { await app.close(); }
  });
});

test('o mesmo aparelho na fila: o aviso diz "Aguardando a instalação em <aparelho> terminar" e leva a ela', async () => {
  await withServer(async url => {
    const { app, page, section } = await open(url);
    try {
      await branchInstall(section, 'Pixel 8 (ligado)');
      await page.evaluate(() => {
        const mine = window.__ops[0];
        const ahead = { ...mine, id: 'bbbbbbbb-0000-4000-8000-000000000000', state: 'BUILDING', request: { ...mine.request, intent: { ...mine.request.intent, ref: 'feat/x' } }, source: { ...mine.source, ref: 'feat/x' }, createdAt: new Date(Date.now() - 60000).toISOString(), updatedAt: new Date().toISOString() };
        window.__ops.push(ahead);
        window.__send(ahead);
      });
      await goTo(page, 'Nova sessão');
      await expect(section.getByText('Aguardando a instalação em Pixel 8 terminar.')).toBeVisible();
      await expect(section.getByRole('button', { name: /^Instalando…/ })).toBeDisabled();
      await section.getByRole('button', { name: 'Ver em Sessões' }).click();
      await expect(page.getByTestId('session-space').getByTestId('session-state')).toHaveText('Aguardando');
    } finally { await app.close(); }
  });
});

test('sessão idêntica a uma em andamento: o botão vira Abrir a sessão em andamento e leva até ela, sem iniciar outra; escolhas diferentes iniciam', async () => {
  const running = { id: 'cccccccc-0000-4000-8000-000000000000', state: 'RUNNING', repositoryId: 'app', stage: 'dsv', platform: 'android', device: 'Pixel 8', sourceMode: 'ref', ref: 'develop', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  await withServer(async url => {
    const { app, page, section } = await open(url);
    try {
      await page.evaluate(session => { window.__sessions = [session]; window.__matchSession = session.id; }, running);
      await section.getByRole('radio', { name: 'Android' }).check();
      await section.getByRole('radio', { name: 'Testar uma branch' }).check();
      const openIt = section.getByRole('button', { name: 'Abrir a sessão em andamento' });
      await expect(openIt).toBeEnabled();
      await expect(section.getByRole('button', { name: 'Iniciar sessão' })).toHaveCount(0);
      await openIt.click();
      await expect(page.getByTestId('session-space')).toBeVisible();
      await expect(page.getByTestId('session-space').getByTestId('session-kind')).toHaveText('Testar uma branch');
      expect(await page.evaluate(() => window.__calls.some(call => call.channel === 'session.start' || call.channel === 'session.plan'))).toBe(false);
      // escolhas diferentes (outro aparelho, outro ambiente, outra branch): nada em andamento é igual, e o botão inicia
      await page.evaluate(() => { window.__matchSession = null; });
      await goTo(page, 'Nova sessão');
      await section.getByRole('radio', { name: 'Desenvolver' }).check();
      await expect(section.getByRole('button', { name: 'Iniciar sessão' })).toBeEnabled();
      await expect(section.getByRole('button', { name: 'Abrir a sessão em andamento' })).toHaveCount(0);
    } finally { await app.close(); }
  });
});

test('o Resumo da Nova sessão usa os campos rotulados: Projeto, Código, Ambiente e Aparelho', async () => {
  await withServer(async url => {
    const { app, section } = await open(url);
    try {
      await section.getByRole('radio', { name: 'Android' }).check();
      const summary = section.getByRole('complementary', { name: 'Resumo' });
      expect(await summary.locator('.session-identity dt').allTextContents()).toEqual(expect.arrayContaining(['Projeto', 'Ambiente', 'Aparelho']));
      await expect(summary.locator('.session-identity')).not.toContainText('·');
    } finally { await app.close(); }
  });
});

test('o nome do app é o do arquivo lido, o núcleo resolve a instalação uma vez por escolha e outra escolha zera o resultado na hora', async () => {
  await withServer(async url => {
    const { app, page, section } = await open(url, { check: { platform: 'android', kind: 'apk', appId: 'br.com.exemplo.app', name: 'Meu App', problem: null } });
    try {
      await section.getByRole('radio', { name: 'Android' }).check();
      await installApp(section, 'De um arquivo');
      await section.getByRole('button', { name: 'Escolher arquivo…' }).click();
      await section.getByLabel('Aparelho', { exact: true }).last().selectOption('emulator-5554');
      await section.getByRole('button', { name: 'Instalar no aparelho' }).click();
      await goTo(page, 'Nova sessão');
      await expect(section.getByText(/Meu App: aguardando em Pixel 8/)).toBeVisible();
      const asked = () => page.evaluate(() => window.__matchCalls);
      const before = await asked();
      for (const state of ['PREPARING', 'INSTALLING', 'VALIDATING', 'DONE']) await page.evaluate(next => window.__change(window.__ops[0].id, { state: next }), state);
      await expect(section.getByText('Meu App instalado em Pixel 8. Funciona sem o Runner.')).toBeVisible();
      expect(await asked(), 'as etapas da instalação não perguntam de novo ao núcleo').toBe(before);
      // outra escolha: o resultado da anterior sai antes de o núcleo responder
      await page.evaluate(() => { window.__matchDelay = 700; });
      await section.getByLabel('Aparelho', { exact: true }).last().selectOption('emulator-5556');
      expect(await section.getByText(/Meu App instalado/).count()).toBe(0);
      // de volta à escolha de antes, o resultado é o dela
      await section.getByLabel('Aparelho', { exact: true }).last().selectOption('emulator-5554');
      await expect(section.getByText('Meu App instalado em Pixel 8. Funciona sem o Runner.')).toBeVisible();
    } finally { await app.close(); }
  });
});

test('a sessão em andamento igual é perguntada de novo quando uma sessão muda de estado', async () => {
  await withServer(async url => {
    const { app, page, section } = await open(url);
    try {
      await section.getByRole('radio', { name: 'Android' }).check();
      await section.getByRole('radio', { name: 'Testar uma branch' }).check();
      await expect(section.getByRole('button', { name: 'Iniciar sessão' })).toBeEnabled();
      const id = 'cccccccc-0000-4000-8000-000000000000';
      await page.evaluate(sessionId => { window.__matchSession = sessionId; for (const listener of window.__listeners) listener({ event: 'session.changed', payload: { id: sessionId, state: 'RUNNING' } }); }, id);
      await expect(section.getByRole('button', { name: 'Abrir a sessão em andamento' })).toBeEnabled();
      await page.evaluate(() => { window.__matchSession = null; for (const listener of window.__listeners) listener({ event: 'session.changed', payload: { id: 'cccccccc-0000-4000-8000-000000000000', state: 'STOPPED' } }); });
      await expect(section.getByRole('button', { name: 'Iniciar sessão' })).toBeEnabled();
    } finally { await app.close(); }
  });
});

test('abrir a sessão em andamento vence a escolha automática da primeira carga de Sessões', async () => {
  const stamp = minutes => new Date(Date.UTC(2026, 11, 7, 10, minutes)).toISOString();
  const target = { id: 'cccccccc-0000-4000-8000-000000000000', state: 'RUNNING', repositoryId: 'app', stage: 'dsv', platform: 'android', device: 'Pixel 8', sourceMode: 'ref', ref: 'develop', createdAt: stamp(1), updatedAt: stamp(1) };
  const newer = { ...target, id: 'dddddddd-0000-4000-8000-000000000000', device: 'Tablet 10', createdAt: stamp(9), updatedAt: stamp(9) };
  await withServer(async url => {
    const { app, page, section } = await open(url);
    try {
      await page.evaluate(([one, two]) => { window.__sessions = [two, one]; window.__matchSession = one.id; }, [target, newer]);
      await section.getByRole('radio', { name: 'Android' }).check();
      await section.getByRole('radio', { name: 'Testar uma branch' }).check();
      await section.getByRole('button', { name: 'Abrir a sessão em andamento' }).click();
      await expect(page.getByTestId('session-space').getByTestId('fact-device')).toHaveText('Pixel 8');
      await page.waitForTimeout(1200);
      await expect(page.getByTestId('session-space').getByTestId('fact-device')).toHaveText('Pixel 8');
    } finally { await app.close(); }
  });
});

test('Tentar de novo abre a nova instalação, e uma instalação que chega de fora não tira a pessoa de onde está', async () => {
  await withServer(async url => {
    const { app, page, section } = await open(url);
    try {
      await branchInstall(section, 'Pixel 8 (ligado)');
      await page.evaluate(() => window.__change(window.__ops[0].id, { state: 'FAILED', error: 'INSTALL_NO_DEVICE' }));
      const failed = await page.evaluate(() => window.__ops[0].id);
      await page.getByTestId('session-space').getByRole('button', { name: /^Tentar de novo/ }).click();
      await expect(page.getByTestId('session-state')).toHaveText('Aguardando');
      await page.evaluate(() => window.__change(window.__ops[0].id, { state: 'DONE' }));
      const outside = await page.evaluate(() => { const first = window.__ops[0]; const made = { ...first, id: '99999999-9999-4999-8999-999999999999', state: 'BUILDING', createdAt: new Date(Date.now() + 5000).toISOString(), updatedAt: new Date().toISOString(), device: { id: 'emulator-5556', name: 'Tablet 10' } }; window.__ops.unshift(made); window.__send(made); return made.id; });
      await expect(page.locator('#session-pick option', { hasText: 'Gerando' })).toHaveCount(1);
      await expect(page.getByTestId('session-state')).toHaveText('Concluído');
      expect(outside).not.toBe(failed);
    } finally { await app.close(); }
  });
});

test('sem aparelho, Testar uma branch diz que depende do Runner e Instalar o app pede um aparelho, sem prometer nada', async () => {
  await withServer(async url => {
    const { app, section } = await open(url, { devices: [] });
    try {
      await section.getByRole('radio', { name: 'Android' }).check();
      await section.getByRole('radio', { name: 'Testar uma branch' }).check();
      await expect(section.getByTestId('summary-text')).toHaveText('O app precisa do Runner aberto.');
      await expect(section.getByTestId('start-effect')).toHaveCount(0);
      await section.getByRole('radio', { name: 'Instalar o app' }).check();
      await expect(section.getByTestId('summary-text')).toHaveText('Ligue ou conecte um aparelho para instalar.');
      await expect(section.locator('.start-bar button')).toBeDisabled();
    } finally { await app.close(); }
  });
});

test('trocar de aparelho enquanto o arquivo é conferido: Instalar espera a conferência e só vale a resposta da última escolha', async () => {
  await withServer(async url => {
    const { app, page, section } = await open(url);
    try {
      await page.evaluate(() => {
        window.__checkDelays = { 'emulator-5554': 800 };
        window.__checks = { 'emulator-5554': { platform: 'android', kind: 'apk', appId: 'br.com.exemplo.app', name: 'app.apk', problem: 'INSTALL_ARCH_INCOMPATIBLE' } };
      });
      await section.getByRole('radio', { name: 'Android' }).check();
      await installApp(section, 'De um arquivo');
      await section.getByRole('button', { name: 'Escolher arquivo…' }).click();
      const device = section.getByLabel('Aparelho', { exact: true }).last();
      await device.selectOption('emulator-5554');
      await expect(section.getByRole('button', { name: 'Instalar no aparelho' })).toBeDisabled();
      await device.selectOption('emulator-5556');
      await expect(section.getByRole('button', { name: 'Instalar no aparelho' })).toBeEnabled();
      await page.waitForTimeout(1200);
      await expect(section.getByRole('alert').filter({ hasText: 'processador' })).toHaveCount(0);
      await expect(section.getByRole('button', { name: 'Instalar no aparelho' })).toBeEnabled();
    } finally { await app.close(); }
  });
});

test('termos do Xcode pendentes: a lista de aparelhos diz a causa, leva a Ajustes e na volta se lê de novo sozinha', async () => {
  test.skip(process.platform !== 'darwin', 'o Xcode só existe no macOS');
  await withServer(async url => {
    const ios = { ...repository, manifest: { ...repository.manifest, platforms: { web: {}, android: {}, ios: {} } } };
    const { app, page, section } = await open(url, { repo: ios, listFails: 'XCODE_LICENSE_REQUIRED', devices: [{ id: 'sim', name: 'iPhone 17', state: 'BOOTABLE' }] });
    try {
      await section.getByRole('radio', { name: 'iPhone' }).check();
      const notice = section.getByRole('alert').filter({ hasText: 'a Apple pede para aceitar os termos' });
      await expect(notice).toBeVisible();
      const asked = () => page.evaluate(() => window.__calls.filter(call => call.channel === 'devices.list').length), before = await asked();
      await notice.getByRole('button', { name: 'Tentar de novo' }).click();
      await expect.poll(asked).toBeGreaterThan(before);
      if (process.env.MR_SHOT) await page.screenshot({ path: process.env.MR_SHOT });
      await expect(notice.getByRole('button', { name: 'Aceitar os termos do Xcode' })).toHaveCount(0);
      await notice.getByRole('button', { name: 'Abrir Ajustes' }).click();
      await expect(page.getByRole('heading', { name: 'Ajustes', level: 1 }).or(page.getByRole('heading', { name: 'Ajustes', level: 2 }))).toBeVisible();
      await page.evaluate(() => { window.__listFails = false; });
      await page.getByRole('button', { name: 'Nova sessão' }).click();
      await expect(section.getByLabel('Aparelho')).toContainText('iPhone 17');
      await expect(notice).toHaveCount(0);
    } finally { await app.close(); }
  });
});
