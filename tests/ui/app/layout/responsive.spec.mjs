import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const WIDTHS = [1280, 1024, 768, 420, 360];
const PAGES = ['Nova sessão', 'Sessões', 'Projetos', 'Ajustes', 'Ajuda', 'Agentes'];

const measure = page => page.evaluate(() => {
  const main = document.querySelector('main');
  const outside = [...document.querySelectorAll('button, a[href], input, select, textarea, summary')].filter(node => {
    const box = node.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && getComputedStyle(node).visibility !== 'hidden' && !node.closest('[hidden]') && (box.left < -1 || box.right > innerWidth + 1);
  }).map(node => (node.getAttribute('aria-label') || node.textContent || node.tagName).trim().slice(0, 40));
  return { overflow: main.scrollWidth - main.clientWidth, page: document.documentElement.scrollWidth - innerWidth, outside };
});

test('nenhuma tela rola na horizontal nem deixa controle fora da janela, de 1280 a 360 px, no claro e no escuro', async () => {
  test.setTimeout(120000);
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-responsive-')));
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: dataDir, MR_CORE_ENTRY: path.resolve('tests/ui/support/core/matrix-core.mjs') } });
  try {
    const page = await app.firstWindow();
    await page.waitForURL(/^runner:/);
    await page.reload();
    const go = name => page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: new RegExp(`^${name}`) }).click();
    for (const theme of ['Tema escuro', 'Tema claro']) {
      await page.getByRole('button', { name: theme }).click();
      for (const name of PAGES) {
        await go(name);
        await page.waitForTimeout(300);
        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: 800 });
          await page.waitForTimeout(150);
          const result = await measure(page);
          const label = `${name} em ${width} px (${theme})`;
          expect.soft(result.overflow, label).toBeLessThanOrEqual(1);
          expect.soft(result.page, label).toBeLessThanOrEqual(1);
          expect.soft(result.outside, label).toEqual([]);
        }
      }
    }
  } finally { await app.close(); await rm(dataDir, { recursive: true, force: true }); }
});
