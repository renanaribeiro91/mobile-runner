import { test, expect, _electron as electron } from '@playwright/test';
import { appendFile, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

test('Ajustes mostra a versão nova do que está pronto, sem virar pendência, e só atualiza quando a pessoa clica', async () => {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-updates-ui-')));
  const core = path.join(directory, 'core.mjs'), calls = path.join(directory, 'calls.jsonl');
  await writeFile(calls, '');
  await writeFile(core, `import { appendFileSync } from 'node:fs';
  process.parentPort.on('message', ({ data: { id, channel, payload } }) => {
    if (channel === 'doctor.install') appendFileSync(${JSON.stringify(calls)}, JSON.stringify(payload) + '\\n');
    const answers = {
      'doctor.run': { prerequisites: [
        { id: 'git', status: 'ok', message: 'Git encontrado.' },
        { id: 'adb', status: 'ok', message: 'adb encontrado.' },
        { id: 'emulator', status: 'blocked', message: 'Emulador ausente.' },
        { id: 'android-studio', status: 'ok', message: 'Android Studio encontrado.' }] },
      'doctor.updates': { updates: [
        { id: 'android-studio', current: '2025.1.2', latest: '2026.2.3 Patch 1', installId: 'android-studio-update' },
        { id: 'adb', current: '37.0.1', latest: '37.0.3', note: 'Atualize pelo programa que o instalou neste computador.' },
        { id: 'emulator', current: '1', latest: '2', installId: 'android-emulator-update' }] },
      'catalog.list': [], 'settings.get': { corporateCaFile: null },
      'prerequisites.catalog': { prerequisites: [] }, 'doctor.install': { id: payload?.id, status: 'started' } };
    if (!Object.hasOwn(answers, channel)) return process.parentPort.postMessage({ id, ok: false, error: { code: 'COMMAND_INVALID' } });
    process.parentPort.postMessage({ id, ok: true, result: answers[channel] });
  });`);
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: directory, MR_CORE_ENTRY: core } });
  try {
    const page = await app.firstWindow();
    await page.getByRole('button', { name: /^Ajustes/ }).click();
    const studio = page.getByRole('listitem').filter({ hasText: 'Android Studio' });
    await expect(studio).toContainText('Versão 2025.1.2 · nova versão 2026.2.3 Patch 1');
    await expect(studio).toContainText('Pronto');
    await expect(page.getByText('3 de 4 prontos')).toBeVisible();
    await expect(page.getByText('nova versão 37.0.3 (opcional). Atualize pelo programa que o instalou neste computador.')).toBeVisible();
    await expect(page.getByText('nova versão 2.', { exact: false }).filter({ hasText: 'Versão 1' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Atualizar', exact: true })).toHaveCount(1);
    expect(await readFile(calls, 'utf8')).toBe('');
    await studio.getByRole('button', { name: 'Atualizar', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: /Aceitar|Aceito/ }).click();
    await expect.poll(async () => JSON.parse((await readFile(calls, 'utf8')) || '{}').id).toBe('android-studio-update');
  } finally { await app.close(); await rm(directory, { recursive: true, force: true }); }
});

test('cada ferramenta anda sozinha: atualizar uma não desabilita as outras, a falha fica na linha dela e o andamento da App Store aparece', async () => {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-alone-ui-')));
  const core = path.join(directory, 'core.mjs'), told = path.join(directory, 'told.jsonl');
  await writeFile(told, '');
  // What the test writes to `told` reaches the screen as the core's own events; an 'installed' leaves the news of that tool out.
  await writeFile(core, `import fs from 'node:fs';
  const done = new Set(); let sent = 0;
  const news = [['adb', '37.0.1', '37.0.3', 'android-sdk-update'], ['emulator', '37.1.8', '37.3.10', 'android-emulator-update'], ['xcode', '26.5', '27.3', 'xcode-update']];
  const tell = payload => { if (payload.status === 'installed') done.add(payload.id); process.parentPort.postMessage({ event: 'doctor.install', payload }); };
  setInterval(() => { const lines = fs.readFileSync(${JSON.stringify(told)}, 'utf8').split('\\n').slice(0, -1); for (; sent < lines.length; sent++) tell(JSON.parse(lines[sent])); }, 20);
  process.parentPort.on('message', ({ data: { id, channel, payload } }) => {
    const answers = { 'doctor.run': { prerequisites: news.map(([tool]) => ({ id: tool, status: 'ok', message: tool + ' encontrado.' })) },
      'doctor.updates': { updates: news.filter(item => !done.has(item[3])).map(([tool, current, latest, installId]) => ({ id: tool, current, latest, installId })) },
      'catalog.list': [], 'settings.get': { corporateCaFile: null }, 'prerequisites.catalog': { prerequisites: [] }, 'doctor.install': { id: payload?.id, status: 'started' } };
    if (!Object.hasOwn(answers, channel)) return process.parentPort.postMessage({ id, ok: false, error: { code: 'COMMAND_INVALID' } });
    process.parentPort.postMessage({ id, ok: true, result: answers[channel] });
  });`);
  const say = event => appendFile(told, `${JSON.stringify(event)}\n`);
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: directory, MR_CORE_ENTRY: core } });
  try {
    const page = await app.firstWindow();
    await page.getByRole('button', { name: /^Ajustes/ }).click();
    const line = version => page.getByRole('listitem').filter({ hasText: `nova versão ${version}` });
    const update = item => item.getByRole('button', { name: 'Atualizar', exact: true });
    const adb = line('37.0.3'), emulator = line('37.3.10'), xcode = line('27.3');
    const accept = async item => { await update(item).click(); await page.getByRole('dialog').getByRole('button', { name: 'Aceitar e instalar' }).click(); };
    await accept(adb);
    await expect(adb.getByRole('status')).toContainText('Instalando…');
    await expect(update(emulator)).toBeEnabled();
    await expect(update(xcode)).toBeEnabled();
    await accept(emulator);
    await say({ id: 'android-emulator-update', status: 'started', step: 'queued' });
    await expect(emulator.getByRole('status')).toContainText('Na fila…');
    await update(xcode).click();
    await say({ id: 'xcode-update', status: 'waiting' });
    await expect(xcode.getByRole('status')).toContainText('Continue na App Store.');
    await say({ id: 'xcode-update', status: 'started', step: 'store', percent: 17 });
    await expect(xcode.getByRole('status')).toContainText(/Baixando na App Store….*17%/);
    await expect(xcode.getByRole('button')).toHaveCount(0);
    if (process.env.MR_SHOT) await page.screenshot({ path: process.env.MR_SHOT, fullPage: true });
    await say({ id: 'android-sdk-update', status: 'failed', code: 'NETWORK_UNREACHABLE' });
    await expect(adb.getByRole('alert')).toBeVisible();
    await expect(update(adb)).toBeEnabled();
    await expect(page.getByRole('alert')).toHaveCount(1);
    await say({ id: 'android-emulator-update', status: 'installed' });
    await expect(emulator).toHaveCount(0);
    await expect(adb.getByRole('alert')).toBeVisible();
    await expect(xcode.getByRole('status')).toContainText('17%');
    await say({ id: 'xcode-update', status: 'installed' });
    await expect(xcode).toHaveCount(0);
  } finally { await app.close(); await rm(directory, { recursive: true, force: true }); }
});
