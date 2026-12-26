import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { createServer } from '../../support/page/renderer.mjs';

const run = promisify(execFile);
const SMALL = 200;
const BIG = 100000;

// The real core and the real log store: a small session and a 29 MB one (100 000 events), timed from the click to the newest lines on screen.
test('os logs abrem rápido e o filtro responde em menos de 100 ms, numa sessão pequena e numa de 100 mil eventos', async () => {
  test.setTimeout(180000);
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-logs-perf-')));
  let server, app;
  try {
    const seed = `import { writeFile, rm } from 'node:fs/promises';
      import path from 'node:path';
      import { createSession } from ${JSON.stringify(pathToFileURL(path.resolve('src/contexts/sessions/application/store/session-store.mjs')).href)};
      import { newEventId } from ${JSON.stringify(pathToFileURL(path.resolve('src/contexts/observation/infrastructure/logs/reading/log-event.mjs')).href)};
      const made = [];
      for (const [stage, count] of [['small', ${SMALL}], ['big', ${BIG}]]) {
        const session = await createSession(process.env.MR_DATA_DIR);
        await rm(path.join(session.root, 'session.json'));
        await writeFile(path.join(session.root, 'state.json'), JSON.stringify({ ...session.state, schemaVersion: 2, state: 'STOPPED', repositoryId: 'travel.planner', stage, platform: 'web' }));
        const start = Date.now() - count * 5;
        const lines = [];
        for (let n = 0; n < count; n++) lines.push(JSON.stringify({ id: newEventId(start + n * 5), sessionId: session.state.id, channel: n % 3 ? 'console' : 'http', severity: n % 50 ? 'info' : 'error', message: 'evento ' + n + ' ' + 'x'.repeat(120), ts: new Date(start + n * 5).toISOString() }));
        await writeFile(path.join(session.root, 'events.jsonl'), lines.join('\\n') + '\\n');
        made.push(stage);
      }`;
    await run(process.execPath, ['--input-type=module', '-e', seed], { env: { ...process.env, MR_DATA_DIR: dataDir }, timeout: 60000, maxBuffer: 1 << 26 });
    server = await createServer({ configFile: path.resolve('vite.config.mjs'), server: { port: 0 } });
    await server.listen();
    const { MR_CORE_ENTRY: _ignored, ...baseEnv } = process.env;
    app = await electron.launch({ args: ['.'], env: { ...baseEnv, MR_DATA_DIR: dataDir, VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
    const page = await app.firstWindow();
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByRole('button', { name: 'Sessões', exact: true }).waitFor();

    // A person opens Sessões after the window has settled (the list is prefetched at idle): the clock starts there, not while the window is still booting.
    await page.waitForTimeout(1500);
    const timeUntil = (trigger, text) => page.evaluate(async ({ trigger: kind, text: wanted }) => {
      const start = performance.now();
      const seen = () => (document.querySelector('[data-testid="log-view"]')?.textContent ?? '').includes(wanted);
      const done = new Promise((resolve, reject) => {
        const watch = new MutationObserver(() => { if (seen()) { watch.disconnect(); resolve(performance.now() - start); } });
        watch.observe(document.body, { childList: true, subtree: true, characterData: true });
        setTimeout(() => { watch.disconnect(); reject(new Error(`sem "${wanted}"`)); }, 20000);
      });
      if (kind.click) [...document.querySelectorAll('button')].find(button => button.textContent.trim() === kind.click).click();
      else if (kind.row) [...document.querySelectorAll('.session-row')].find(row => row.textContent.includes(kind.row)).click();
      else if (kind.search !== undefined) { const input = document.querySelector('input[aria-label="Buscar nos logs"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, kind.search); input.dispatchEvent(new Event('input', { bubbles: true })); }
      return done;
    }, { trigger, text });

    const measured = {};
    measured.bigFirst = await timeUntil({ click: 'Sessões' }, `evento ${BIG - 1} `);
    const toList = async () => { await page.locator('#session-pick').selectOption({ label: 'Todas as sessões' }); await page.locator('.session-row').first().waitFor(); };
    await toList();
    measured.smallPick = await timeUntil({ row: 'small' }, `evento ${SMALL - 1} `);
    await toList();
    measured.bigPick = await timeUntil({ row: 'big' }, `evento ${BIG - 1} `);
    measured.filter = await timeUntil({ search: 'evento 99' }, 'evento 99999 ');
    console.log(`logs abrem: sessão grande (100000 eventos) ${measured.bigFirst.toFixed(0)} ms na primeira abertura, ${measured.bigPick.toFixed(0)} ms ao voltar; pequena (${SMALL}) ${measured.smallPick.toFixed(0)} ms; filtro ${measured.filter.toFixed(0)} ms`);
        expect(measured.bigFirst).toBeLessThan(150);
    expect(measured.smallPick).toBeLessThan(150);
    expect(measured.bigPick).toBeLessThan(150);
    expect(measured.filter).toBeLessThan(100);
  } finally {
    await app?.close();
    await server?.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});
