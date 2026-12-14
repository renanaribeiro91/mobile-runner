import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const repo = path.resolve(import.meta.dirname, '../..');
const output = path.join(repo, '.godmode/runs/fechamento/final');
const require = createRequire(path.join(repo, 'package.json'));
const { _electron: electron } = require('@playwright/test');
await mkdir(output, { recursive: true });

const app = await electron.launch({ args: [repo], cwd: repo, env: { ...process.env, MR_DATA_DIR: process.env.MR_DATA_DIR } });
try {
  const page = await app.firstWindow();
  page.on('pageerror', error => console.error('PAGEERROR', error.message));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('navigation', { name: 'Navegação principal' }).waitFor();
  await page.waitForTimeout(2500);
  const nav = name => page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name, exact: true }).click();
  const shots = async (name, ready = async () => {}) => {
    for (const [theme, button] of [['dark', 'Tema escuro'], ['light', 'Tema claro']]) {
      await page.getByRole('button', { name: button }).click();
      for (const [width, height] of [[1280, 800], [420, 900]]) {
        await page.setViewportSize({ width, height });
        await page.mouse.move(width - 3, height - 3);
        await ready();
        await page.waitForTimeout(500);
        await page.screenshot({ path: path.join(output, `${name}-${theme}-${width}.png`), fullPage: width < 800 && !name.endsWith('-lista') });
      }
    }
    await page.setViewportSize({ width: 1280, height: 800 });
  };
  await nav('Nova sessão'); await page.waitForTimeout(1500); await shots('nova-sessao');
  await nav('Sessões'); await page.waitForTimeout(2500); await shots('sessoes-aberta');
  await page.getByLabel('Sessão', { exact: true }).selectOption({ label: 'Todas as sessões' }).catch(() => {});
  await page.waitForTimeout(800); await shots('sessoes-lista');
  await nav('Projetos'); await page.waitForTimeout(1000); await shots('projetos-lista');
  await page.getByRole('button', { name: /^Abrir checkout-mfe/ }).click();
  await page.waitForTimeout(2500); await shots('projeto-visao-geral');
  await page.getByRole('tab', { name: 'Configuração' }).click(); await page.waitForTimeout(1200); await shots('projeto-config-com-arquivo');
  await page.getByRole('button', { name: 'Todos os projetos' }).click();
  await page.getByRole('button', { name: /^Abrir banco-app/ }).click();
  await page.waitForTimeout(2500); await shots('projeto-sem-arquivo-visao-geral');
  await page.getByRole('tab', { name: 'Configuração' }).click(); await page.waitForTimeout(1200); await shots('projeto-config-sem-arquivo');
  await nav('Ajustes'); await page.waitForTimeout(1500); await shots('ajustes');
  const space = page.locator('summary', { hasText: 'Liberar espaço' });
  if (await space.count()) { await space.click(); await page.waitForTimeout(1500); await shots('ajustes-liberar-espaco'); }
  await nav('Ajuda'); await page.waitForTimeout(1000); await shots('ajuda');
  await nav('Agentes'); await page.getByText('Verificando o Claude').waitFor({ state: 'hidden', timeout: 20000 }).catch(() => {}); await page.waitForTimeout(800); await shots('claude', () => page.getByText('Verificando o Claude').waitFor({ state: 'hidden', timeout: 20000 }).catch(() => {}));
} finally { await app.close(); }
