// The Agents tab "Acessos no Mac e nos aparelhos" against the real adb and devicectl of this computer: screenshots, and the processes the Runner starts while the tab is open vs closed.
// Usage: node tests/ui/capture-agentes.mjs [outputDir] [seconds]   (needs `npm run build` first)
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const repo = path.resolve(import.meta.dirname, '../..');
const output = path.resolve(process.argv[2] ?? path.join(repo, '.godmode/runs/sessao'));
const seconds = Number(process.argv[3] ?? 40);
const { _electron: electron } = createRequire(path.join(repo, 'package.json'))('@playwright/test');
const fakeCore = 'process.parentPort.on("message", ({ data: { id, channel } }) => process.parentPort.postMessage({ id, ok: true, result: channel === "catalog.list" ? [] : channel === "session.list" ? [] : {} }));';
const processes = () => new Promise(resolve => execFile('/bin/ps', ['-A', '-o', 'pid=,ppid=,command='], { maxBuffer: 16 * 1024 * 1024 }, (_error, stdout) =>
  resolve(String(stdout).split('\n').map(line => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line)).filter(Boolean).map(([, pid, ppid, command]) => ({ pid: Number(pid), ppid: Number(ppid), command })))));

await mkdir(output, { recursive: true });
const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-agentes-')));
await writeFile(path.join(dataDir, 'fake-core.mjs'), fakeCore);
const app = await electron.launch({ args: ['.'], cwd: repo, env: { ...process.env, MR_DATA_DIR: dataDir, MR_CORE_ENTRY: path.join(dataDir, 'fake-core.mjs') } });
try {
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1280, height: 1000 });
  const mainPid = await app.evaluate(() => process.pid);
  const tool = /\/(adb|xcrun|devicectl|DevToolsSecurity|sw_vers|osascript)(\s|$)/;
  const seen = new Map();
  const sample = async () => { for (const item of await processes()) if (item.ppid === mainPid && tool.test(item.command) && !seen.has(item.pid)) seen.set(item.pid, { at: Date.now(), name: tool.exec(item.command)[1], command: item.command.split(' ').slice(0, 3).join(' ') }); };
  const measure = async label => {
    seen.clear();
    const stop = Date.now() + seconds * 1000;
    while (Date.now() < stop) { await sample(); await new Promise(done => setTimeout(done, 100)); }
    const counts = {};
    for (const { name } of seen.values()) counts[name] = (counts[name] ?? 0) + 1;
    const total = [...seen.values()].length;
    console.log(JSON.stringify({ label, seconds, spawns: total, perMinute: +(total * 60 / seconds).toFixed(1), byTool: counts }));
  };
  await page.getByRole('navigation').getByRole('button', { name: 'Projetos', exact: true }).click();
  await measure('aba fechada');
  await page.getByRole('navigation').getByRole('button', { name: 'Agentes', exact: true }).click();
  await page.getByRole('region', { name: 'Acessos no Mac e nos aparelhos' }).waitFor({ timeout: 30000 });
  await page.waitForTimeout(5000);
  for (const [theme, button] of [['dark', 'Tema escuro'], ['light', 'Tema claro']]) {
    await page.getByRole('button', { name: button }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(output, `agentes-${theme}.png`), fullPage: true });
  }
  console.log(await page.getByRole('region', { name: 'Acessos no Mac e nos aparelhos' }).textContent());
  await measure('aba aberta (visível)');
  await page.getByRole('navigation').getByRole('button', { name: 'Projetos', exact: true }).click();
  await measure('aba fechada de novo');
} finally { await app.close(); await rm(dataDir, { recursive: true, force: true }); }
