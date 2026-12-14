import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const launch = directory => electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: directory } });
const windowState = app => app.evaluate(({ BrowserWindow }) => {
  const [win] = BrowserWindow.getAllWindows();
  return { maximized: win.isMaximized(), fullScreen: win.isFullScreen(), size: win.getSize(), minimum: win.getMinimumSize() };
});

test('a janela tem tamanho mínimo, maximiza, lembra o estado e o menu Janela existe em português', async () => {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-window-')));
  try {
    let app = await launch(directory);
    await app.firstWindow();
    const first = await windowState(app);
    expect(first.minimum).toEqual([800, 560]);
    const labels = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.map(item => [item.label, item.submenu.items.map(entry => entry.label)]));
    expect(labels.find(([label]) => label === 'Janela')[1]).toEqual(expect.arrayContaining(['Minimizar', 'Zoom', 'Tela cheia']));
    expect(labels.find(([label]) => label === 'Editar')[1]).toEqual(expect.arrayContaining(['Copiar', 'Colar']));
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].maximize());
    await expect.poll(async () => (await windowState(app)).maximized).toBe(true);
    await app.close();
    app = await launch(directory);
    await app.firstWindow();
    await expect.poll(async () => (await windowState(app)).maximized).toBe(true);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setFullScreen(true));
    await expect.poll(async () => (await windowState(app)).fullScreen).toBe(true);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setFullScreen(false));
    await expect.poll(async () => (await windowState(app)).fullScreen).toBe(false);
    await app.close();
  } finally { await rm(directory, { recursive: true, force: true }); }
});
