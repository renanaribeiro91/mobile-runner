import { test, expect, _electron as electron } from '@playwright/test';
import { createServer } from '../../support/page/renderer.mjs';

test.use({ actionTimeout: 8000 });

const word = 'ERRO_SEM_ESPACOS_'.padEnd(220, 'x');
const longPath = `/Users/pessoa/Library/Application Support/mobile-runner/cache/${'diretorio-muito-longo/'.repeat(8)}certificado-corporativo-da-empresa.pem`;
const longName = 'Aplicativo de pagamentos e checkout com um nome realmente muito longo para conferir a quebra de linha';
const longBranch = `feature/${'ajuste-do-fluxo-de-confirmacao-'.repeat(5)}final`;
const repository = { id: 'loja', checkoutPath: `/work/${'pasta-muito-longa-'.repeat(8)}loja`, defaultBranch: longBranch, manifest: { displayName: longName, stages: { dsv: {} }, platforms: { web: {}, android: {} }, variants: [] } };
const device = (id, name) => ({ id, name, platform: 'android', state: 'RUNNING', physical: false });

async function open() {
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['tests/ui/support/windows/blank-window-main.cjs'] });
  const page = await app.firstWindow();
  await page.addInitScript(({ repository, word, longPath, longBranch, longName }) => {
    window.runner = {
      on: () => () => {},
      invoke: async (channel, payload) => {
        if (channel === 'catalog.list') return [repository];
        if (channel === 'doctor.run') return { prerequisites: [
          { id: 'node', status: 'ok', message: `Node ${word}`, version: word },
          { id: 'registry', status: 'blocked', message: `${longPath} ${word}`, what: longPath, action: 'configure' },
          { id: 'corporate-ca', status: 'blocked', message: word }] };
        if (channel === 'settings.get') return { corporateCaFile: longPath, iosSigningTeam: 'T1', signingTeams: [{ id: 'T1', name: longName }, { id: 'T2', name: word }] };
        if (channel === 'git.branches') return { current: { name: longBranch, subject: word, committedAt: new Date().toISOString(), unpushed: false, dirty: false }, branches: [{ name: longBranch }], tags: [] };
        if (channel === 'devices.list') return [{ id: 'emulator-5554', name: `${longName} ${word}`, platform: 'android', state: 'RUNNING' }];
        if (channel === 'cache.estimate') return { groups: {}, blockedBy: [] };
        if (channel === 'contract.read') return { repositoryId: 'loja', file: '.mobile-runner.json', version: { branch: longBranch, sha: 'a' }, folderBranch: longBranch, editable: true, present: false, contract: null, scripts: [] };
        if (channel === 'update.check') return { available: false, current: '1.0.0', latest: '1.0.0' };
        return [];
      },
    };
  }, { repository, word, longPath, longBranch, longName });
  await page.goto(server.resolvedUrls.local[0]);
  return { app, server, page };
}

const overflowing = page => page.evaluate(() => {
  const visible = [...document.querySelectorAll('.page:not([hidden])')];
  const found = [];
  for (const root of visible) {
    const box = root.getBoundingClientRect();
    for (const node of root.querySelectorAll('*')) {
      const rect = node.getBoundingClientRect();
      if (rect.width && rect.right > Math.min(box.right, innerWidth) + 1 && !node.closest('[hidden], .sr-only, select, option, [aria-hidden="true"]')) found.push(`${node.tagName}.${node.className} ${Math.round(rect.right)}`);
    }
  }
  return [document.documentElement.scrollWidth > innerWidth ? 'page scroll' : '', ...found.slice(0, 8)].filter(Boolean);
});

for (const width of [1280, 760, 420]) {
  test(`textos longos não quebram Nova sessão e Ajustes (${width}px)`, async () => {
    const { app, server, page } = await open();
    try {
      await page.setViewportSize({ width, height: 900 });
      const nav = page.getByRole('navigation', { name: 'Navegação principal' });
      await page.getByRole('region', { name: 'Nova sessão' }).getByLabel('Projeto', { exact: true }).selectOption('loja');
      for (const platform of [/Android/, /Navegador/]) await page.getByRole('region', { name: 'Nova sessão' }).getByRole('radio', { name: platform }).first().check().catch(() => {});
      await page.waitForTimeout(500);
      expect(await overflowing(page)).toEqual([]);
      if (process.env.MR_SHOTS) await page.screenshot({ path: `${process.env.MR_SHOTS}/nova-sessao-longo-${width}.png`, fullPage: true });
      await nav.getByRole('button', { name: /^Ajustes/ }).click();
      await page.waitForTimeout(500);
      for (const summary of await page.locator('.page:not([hidden]) summary').all()) await summary.click();
      await page.waitForTimeout(300);
      expect(await overflowing(page)).toEqual([]);
      if (process.env.MR_SHOTS) await page.screenshot({ path: `${process.env.MR_SHOTS}/ajustes-longo-${width}.png`, fullPage: true });
    } finally { await app.close(); await server.close(); }
  });
}
