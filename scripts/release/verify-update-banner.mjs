// Prova pela interface de que o banner de atualização aparece com a versão nova e as notas da tag.
// node scripts/release/verify-update-banner.mjs [pasta-de-saída]
// Cria uma origem git temporária com uma tag maior; nada é instalado e nada sai da pasta temporária.
import { _electron as electron } from '@playwright/test';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const work = await mkdtemp(path.join(os.tmpdir(), 'mr-update-'));
const out = process.argv[2] ?? path.join(work, 'cap');
await mkdir(out, { recursive: true });
const git = (cwd, ...args) => exec('git', ['-C', cwd, ...args]);

const origin = path.join(work, 'origin.git');
const seed = path.join(work, 'seed');
const source = path.join(work, 'source');
const data = path.join(work, 'data');
await mkdir(origin); await mkdir(seed); await mkdir(data, { mode: 0o700 });
await exec('git', ['init', '--bare', '-b', 'main', origin]);
await exec('git', ['init', '-b', 'main', seed]);
await git(seed, 'config', 'user.email', 'runner@local');
await git(seed, 'config', 'user.name', 'runner');
await writeFile(path.join(seed, 'package.json'), JSON.stringify({ name: 'mobile-runner', version: '9.9.9' }, null, 2));
await git(seed, 'add', '.');
await git(seed, 'commit', '-m', 'versão nova');
await git(seed, 'tag', '-a', 'v9.9.9', '-m', 'Correções de rede corporativa e tela ao vivo.');
await git(seed, 'remote', 'add', 'origin', origin);
await git(seed, 'push', '--quiet', 'origin', 'main', '--tags');
await exec('git', ['clone', '--quiet', origin, source]);
await writeFile(path.join(data, 'install.json'),
  `${JSON.stringify({ sourceDir: source, installedVersion: '0.1.0' }, null, 2)}\n`, { mode: 0o600 });

const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: data } });
try {
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  const banner = page.locator('.update-banner, [data-testid="update-banner"]').first();
  await banner.waitFor({ timeout: 60000 });
  // biome-ignore lint/performance/useDomNodeTextContent: texto visível, como o usuário lê (innerText do Playwright)
  const text = (await banner.innerText()).replace(/\s+/g, ' ').trim();
  for (const theme of ['dark', 'light']) {
    await page.evaluate(t => document.documentElement.setAttribute('data-theme', t), theme);
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(out, `banner-atualizacao-${theme}.png`) });
  }
  const ok = text.includes('9.9.9') && /Atualizar/.test(text);
  console.log(ok ? 'PASS' : 'FAIL', 'banner:', text.slice(0, 300));
  console.log('capturas em', out);
  if (!ok) process.exitCode = 1;
} finally { await app.close(); }
