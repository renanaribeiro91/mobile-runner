import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const repo = path.resolve(import.meta.dirname, '../..');
const output = path.join(repo, '.godmode/runs/fechamento/responsivo', process.env.TAG ?? 'depois');
const require = createRequire(path.join(repo, 'package.json'));
const { _electron: electron } = require('@playwright/test');
await mkdir(output, { recursive: true });
const WIDTHS = [[1280, 800], [1024, 768], [768, 900], [420, 900], [360, 800]];
const rows = [];
const app = await electron.launch({ args: [repo], cwd: repo, env: { ...process.env, MR_DATA_DIR: process.env.MR_DATA_DIR } });
try {
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('navigation', { name: 'Navegação principal' }).waitFor();
  await page.waitForTimeout(2500);
  const nav = name => page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: new RegExp(`^${name}`) }).click();
  const measure = () => page.evaluate(() => {
    const main = document.querySelector('main') ?? document.body;
    const outside = [...document.querySelectorAll('button, a[href], input, select, textarea, summary')].filter(node => {
      const r = node.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(node).visibility !== 'hidden' && !node.closest('[hidden]') && (r.left < -1 || r.right > innerWidth + 1);
    }).map(node => (node.getAttribute('aria-label') || node.textContent || node.tagName).trim().slice(0, 40));
    return { mainOverflow: main.scrollWidth - main.clientWidth, pageOverflow: document.documentElement.scrollWidth - innerWidth, outside };
  });
  const shots = async (name, ready = async () => {}) => {
    for (const [theme, button] of [['escuro', 'Tema escuro'], ['claro', 'Tema claro']]) {
      await page.getByRole('button', { name: button }).click();
      for (const [width, height] of WIDTHS) {
        await page.setViewportSize({ width, height });
        await page.mouse.move(width - 3, height - 3);
        await ready();
        await page.waitForTimeout(400);
        rows.push({ tela: name, tema: theme, largura: width, ...await measure() });
        await page.screenshot({ path: path.join(output, `${name}-${theme}-${width}.png`), fullPage: false });
      }
    }
    await page.setViewportSize({ width: 1280, height: 800 });
  };
  await nav('Nova sessão'); await page.waitForTimeout(1500); await shots('nova-sessao');
  await nav('Sessões'); await page.waitForTimeout(2500); await shots('sessoes');
  const details = () => page.locator('.session-space .plan-details > summary');
  if (await details().count()) { await details().click(); await shots('sessoes-detalhes', async () => { await page.locator('.session-space .plan-details').evaluate(n => n.scrollIntoView({ block: 'center' })).catch(() => {}); }); await details().click(); }
  await page.getByLabel('Sessão', { exact: true }).selectOption({ label: 'Todas as sessões' }).catch(() => {});
  await page.waitForTimeout(800); await shots('sessoes-lista');
  await nav('Projetos'); await page.waitForTimeout(1000); await shots('projetos-lista');
  await page.getByRole('button', { name: /^Abrir checkout-mfe/ }).click();
  await page.waitForTimeout(2500); await shots('projeto-visao-geral');
  await page.getByRole('tab', { name: 'Configuração' }).click(); await page.waitForTimeout(1200); await shots('projeto-configuracao');
  await nav('Ajustes'); await page.waitForTimeout(1500); await shots('ajustes');
  await nav('Ajuda'); await page.waitForTimeout(1000); await shots('ajuda');
  await nav('Agentes'); await page.getByText('Verificando o agente').waitFor({ state: 'hidden', timeout: 20000 }).catch(() => {}); await page.waitForTimeout(800); await shots('claude');
} finally { await writeFile(path.join(output, 'medidas.json'), JSON.stringify(rows, null, 1)); await app.close(); }
const bad = rows.filter(row => row.mainOverflow > 1 || row.pageOverflow > 1 || row.outside.length);
console.log(`${rows.length} medidas, ${bad.length} com defeito`);
for (const row of bad) console.log(row.tela, row.tema, row.largura, `main+${row.mainOverflow} pagina+${row.pageOverflow}`, row.outside.slice(0, 3).join(' | '));
