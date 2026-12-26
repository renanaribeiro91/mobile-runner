import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

test('tema abre escuro com armazenamento vazio ou bloqueado, e lembra a escolha quando há armazenamento', async () => {
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-theme-')));
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: dataDir } });
  try {
    const page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme', 'dark');

    const switcher = page.getByRole('group', { name: 'Tema' });
    await switcher.getByRole('button', { name: 'Tema claro' }).click();
    await expect(html).toHaveAttribute('data-theme', 'light');
    await page.reload();
    await expect(html).toHaveAttribute('data-theme', 'light');

    // Storage unavailable (blocked site data): the app still opens, dark, and the switch still works for the session.
    await page.evaluate(() => localStorage.clear());
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } });
    });
    await page.reload();
    await expect(html).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('navigation', { name: 'Navegação principal' })).toBeVisible();
    await switcher.getByRole('button', { name: 'Tema claro' }).click();
    await expect(html).toHaveAttribute('data-theme', 'light');
    expect(errors).toEqual([]);
  } finally { await app.close(); await rm(dataDir, { recursive: true, force: true }); }
});
