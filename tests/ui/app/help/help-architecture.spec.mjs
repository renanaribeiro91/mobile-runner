import { test, expect, _electron as electron } from '@playwright/test';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../../support/page/renderer.mjs';

const shots = path.resolve('.godmode/runs/m4/pente-fino');

test('Ajuda: "Como o Runner funciona" abre com os três diagramas carregados, sem rolagem horizontal, nos dois temas e em 1280 e 420 px', async () => {
  test.setTimeout(90000);
  await mkdir(shots, { recursive: true });
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-help-')));
  const server = await createServer({ configFile: path.resolve('vite.config.mjs'), server: { port: 0 } });
  await server.listen();
  const { MR_CORE_ENTRY: _ignored, ...baseEnv } = process.env;
  const app = await electron.launch({ args: ['.'], env: { ...baseEnv, MR_DATA_DIR: dataDir, VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
  try {
    const page = await app.firstWindow();
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByRole('button', { name: 'Ajuda', exact: true }).click();
    await page.getByRole('button', { name: 'Como o Runner funciona' }).click();
    await expect(page.getByRole('heading', { name: 'Como o Runner funciona' }).first()).toBeVisible();
    const images = page.locator('main img');
    await expect(images).toHaveCount(3);
    for (const [theme, button] of [['escuro', 'Tema escuro'], ['claro', 'Tema claro']]) {
      await page.getByRole('button', { name: button }).click();
      for (const width of [1280, 420]) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(300);
        const loaded = await images.evaluateAll(nodes => nodes.map(node => node.complete && node.naturalWidth > 0));
        expect(loaded).toEqual([true, true, true]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
        await page.screenshot({ path: path.join(shots, `ajuda-arquitetura-${theme}-${width}.png`), fullPage: true });
      }
    }
  } finally { await app.close(); await server.close(); await rm(dataDir, { recursive: true, force: true }); }
});

test('Ajuda: a busca filtra os guias, o rodapé vai ao guia seguinte e ao anterior, e um link dentro do guia abre o guia dele', async () => {
  test.setTimeout(90000);
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-help-nav-')));
  const server = await createServer({ configFile: path.resolve('vite.config.mjs'), server: { port: 0 } });
  await server.listen();
  const { MR_CORE_ENTRY: _ignored, ...baseEnv } = process.env;
  const app = await electron.launch({ args: ['.'], env: { ...baseEnv, MR_DATA_DIR: dataDir, VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
  try {
    const page = await app.firstWindow();
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByRole('button', { name: 'Ajuda', exact: true }).click();
    const index = page.getByRole('navigation', { name: 'Índice da documentação' });
    await expect(index.getByRole('button', { name: 'Primeiros passos' })).toBeVisible();
    const total = await index.getByRole('button').count();
    await page.getByPlaceholder('Buscar nos guias').fill('VPN');
    await expect(index.getByRole('button', { name: 'Rede e VPN' })).toBeVisible();
    expect(await index.getByRole('button').count()).toBeLessThan(total);
    await page.getByPlaceholder('Buscar nos guias').fill('zzzz-sem-resultado');
    await expect(page.getByText('Nenhum guia encontrado.')).toBeVisible();
    await page.getByPlaceholder('Buscar nos guias').fill('');
    await index.getByRole('button', { name: 'Primeiros passos' }).click();
    await page.getByRole('button', { name: /^Próximo guia: / }).click();
    await expect(index.getByRole('button', { name: 'Instalar e atualizar' })).toHaveAttribute('aria-current', 'page');
    await page.getByRole('button', { name: /^Guia anterior: / }).click();
    await expect(index.getByRole('button', { name: 'Primeiros passos' })).toHaveAttribute('aria-current', 'page');
    await page.locator('.help-markdown').getByRole('link', { name: /Rede e VPN/ }).first().click();
    await expect(index.getByRole('button', { name: 'Rede e VPN' })).toHaveAttribute('aria-current', 'page');

    await index.getByRole('button', { name: 'Exemplos de projetos' }).click();
    for (let twice = 0; twice < 2; twice++) {
      await page.locator('.help-markdown').getByRole('link', { name: 'Caso 3', exact: true }).click();
      await expect(page.getByRole('heading', { name: /^Caso 3:/ })).toBeInViewport();
      await expect(page.getByRole('heading', { name: 'Exemplos de projetos' })).not.toBeInViewport();
    }
    await page.getByRole('button', { name: /^Próximo guia: / }).click();
    await expect(page.locator('.help-markdown h2').first()).toBeInViewport();
    await index.getByRole('button', { name: 'Habilidades do Copiloto' }).click();
    await expect(index.locator('[aria-current]')).toBeInViewport();
    await page.getByText('Neste guia', { exact: true }).click();
    await page.locator('.help-topics').getByRole('link', { name: 'O que há na pasta de evidências' }).click();
    await expect(page.getByRole('heading', { name: 'O que há na pasta de evidências' })).toBeInViewport();
    await mkdir(shots, { recursive: true });
    for (const [theme, button] of [['escuro', 'Tema escuro'], ['claro', 'Tema claro']]) {
      await page.getByRole('button', { name: button }).click();
      for (const width of [1280, 700]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
        const [layout, article] = await Promise.all(['.help-layout', '.help-article'].map(area => page.locator(area).evaluate(node => node.getBoundingClientRect().width)));
        if (width === 700) expect(article, 'o guia usa a largura toda da janela estreita').toBeGreaterThan(layout - 2);
        for (const [part, heading] of [['topo', 'Habilidades do Copiloto'], ['exemplo', /^validar: conferir/]]) {
          await page.getByRole('article').getByRole('heading', { name: heading }).evaluate(node => node.scrollIntoView({ block: 'start' }));
          await page.screenshot({ path: path.join(shots, `ajuda-copiloto-${part}-${theme}-${width}.png`) });
        }
      }
    }
  } finally { await app.close(); await server.close(); await rm(dataDir, { recursive: true, force: true }); }
});

const fakeCore = `
process.parentPort.on('message', ({ data: { id, channel } }) => {
  const lists = ['catalog.list', 'session.list', 'logs.query'];
  process.parentPort.postMessage({ id, ok: true, result: lists.includes(channel) ? [] : channel === 'mirror.phones' ? { limit: 2, phones: [], saved: [] } : {} });
});`;

test('Ajuda: o guia pedido por outra tela abre mesmo com uma busca escrita, e depois dele a escolha da pessoa fica quando o app se redesenha', async () => {
  test.setTimeout(60000);
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-help-asked-')));
  const core = path.join(dataDir, 'core.mjs');
  await writeFile(core, fakeCore);
  const server = await createServer({ configFile: path.resolve('vite.config.mjs'), server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: dataDir, MR_CORE_ENTRY: core, VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
  try {
    const page = await app.firstWindow();
    await page.setViewportSize({ width: 1280, height: 900 });
    const index = page.getByRole('navigation', { name: 'Índice da documentação' }), search = page.getByPlaceholder('Buscar nos guias');
    const reading = title => expect(index.getByRole('button', { name: title })).toHaveAttribute('aria-current', 'page');
    const askFromMirror = async () => {
      await page.getByRole('button', { name: 'Espelhamento', exact: true }).click();
      await page.getByRole('button', { name: 'Ver o guia' }).click();
    };
    await page.getByRole('button', { name: 'Ajuda', exact: true }).click();
    await search.fill('zzzz-sem-resultado');
    await askFromMirror();
    await expect(search).toHaveValue('');
    await reading('Espelhar celulares');
    await index.getByRole('button', { name: 'Primeiros passos' }).click();
    await page.getByRole('button', { name: 'Tema escuro' }).click();
    await page.getByRole('button', { name: 'Projetos', exact: true }).click();
    await page.getByRole('button', { name: 'Ajuda', exact: true }).click();
    await reading('Primeiros passos');
    await askFromMirror();
    await reading('Espelhar celulares');
  } finally { await app.close(); await server.close(); await rm(dataDir, { recursive: true, force: true }); }
});
