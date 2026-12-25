// Primeira abertura pela interface com pasta de dados vazia: prova que a tela inicial diz o próximo passo.
import { _electron as electron } from '@playwright/test';
import { mkdtemp, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const data = await mkdtemp(path.join(os.tmpdir(), 'mr-first-run-'));
const out = process.argv[2] ?? path.join(data, 'cap');
await mkdir(out, { recursive: true });
const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: data } });
try {
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(4000);
  for (const theme of ['dark', 'light']) {
    await page.evaluate(t => document.documentElement.setAttribute('data-theme', t), theme);
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(out, `primeira-abertura-${theme}.png`), fullPage: true });
  }
  // biome-ignore lint/performance/useDomNodeTextContent: texto visível, como o usuário lê (innerText do Playwright)
  const text = await page.locator('body').innerText();
  console.log('DATA_DIR', data);
  console.log('TEXTO---');
  console.log(text.slice(0, 1200));
} finally { await app.close(); }
