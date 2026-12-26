import { test, expect, _electron as electron } from '@playwright/test';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { createServer } from '../../support/page/renderer.mjs';

const run = promisify(execFile);
const shots = path.resolve('.godmode/runs/m4/pente-fino');
const SCREENS = ['Nova sessão', 'Sessões', 'Projetos', 'Agentes', 'Ajustes', 'Ajuda'];

// The real core and a few stopped sessions: every screen in both themes at the wide and the narrow window, never wider than the window.
test('toda tela cabe na janela larga e na estreita, nos dois temas, com capturas em pente-fino', async () => {
  test.setTimeout(180000);
  await mkdir(shots, { recursive: true });
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-fino-')));
  let server, app;
  try {
    const seed = `import { rm, writeFile } from 'node:fs/promises';
      import path from 'node:path';
      import { createSession } from ${JSON.stringify(pathToFileURL(path.resolve('src/contexts/sessions/application/store/session-store.mjs')).href)};
      import { newEventId } from ${JSON.stringify(pathToFileURL(path.resolve('src/contexts/observation/infrastructure/logs/reading/log-event.mjs')).href)};
      for (const [stage, platform] of [['dsv', 'web'], ['hml', 'android'], ['prd', 'ios']]) {
        const session = await createSession(process.env.MR_DATA_DIR);
        await rm(path.join(session.root, 'session.json'));
        await writeFile(path.join(session.root, 'state.json'), JSON.stringify({ ...session.state, schemaVersion: 2, state: 'STOPPED', repositoryId: 'travel.planner', stage, platform }));
        const start = Date.now() - 300 * 5;
        await writeFile(path.join(session.root, 'events.jsonl'), Array.from({ length: 300 }, (_, n) => JSON.stringify({ id: newEventId(start + n * 5), sessionId: session.state.id, channel: n % 3 ? 'console' : 'http', severity: n % 40 ? 'info' : 'error', message: 'evento ' + n, ts: new Date(start + n * 5).toISOString() })).join('\\n') + '\\n');
      }`;
    await run(process.execPath, ['--input-type=module', '-e', seed], { env: { ...process.env, MR_DATA_DIR: dataDir }, timeout: 60000 });
    server = await createServer({ configFile: path.resolve('vite.config.mjs'), server: { port: 0 } });
    await server.listen();
    const { MR_CORE_ENTRY: _ignored, ...baseEnv } = process.env;
    app = await electron.launch({ args: ['.'], env: { ...baseEnv, MR_DATA_DIR: dataDir, VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
    const page = await app.firstWindow();
    for (const [width, height] of [[1280, 900], [420, 900]]) {
      await page.setViewportSize({ width, height });
      for (const [theme, button] of [['escuro', 'Tema escuro'], ['claro', 'Tema claro']]) {
        await page.getByRole('button', { name: button }).click();
        for (const name of SCREENS) {
          await page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
          await page.getByRole('heading', { level: 1 }).first().waitFor();
          await page.waitForTimeout(700);
          const head = await page.evaluate(() => { const page = document.querySelector('.page:not([hidden])'); return { size: getComputedStyle(page.querySelector(':scope > h1')).fontSize, description: Boolean(page.querySelector(':scope > .page-description')?.getBoundingClientRect().height) }; });
          expect(head, `${name} em ${width} px: cabeçalho de página igual ao das outras telas`).toEqual({ size: '26px', description: !(name === 'Sessões' && width > 1100) });
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
          expect(overflow, `${name} em ${width} px passa da janela`).toBeLessThanOrEqual(1);
          if (name === 'Sessões') {
            const crowded = await page.evaluate(() => [...document.querySelectorAll('.log-head > *')].filter(cell => getComputedStyle(cell).display !== 'none').flatMap((cell, index, cells) => {
              const box = cell.getBoundingClientRect(), next = cells[index + 1]?.getBoundingClientRect();
              return (cell.scrollWidth > cell.clientWidth + 1 || (next && box.right > next.left + 1)) ? [`${cell.textContent} ${Math.round(box.left)}-${Math.round(box.right)} next ${Math.round(next?.left ?? -1)} scroll ${cell.scrollWidth}/${cell.clientWidth}`] : [];
            }));
            expect(crowded, `rótulos do cabeçalho dos logs se sobrepõem ou cortam em ${width} px`).toEqual([]);
          }
          await page.screenshot({ path: path.join(shots, `${name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]+/g, '-')}-${theme}-${width}.png`), fullPage: width < 800 });
        }
      }
    }
  } finally {
    await app?.close();
    await server?.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});
