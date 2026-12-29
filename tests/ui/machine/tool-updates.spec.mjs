import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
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
        { id: 'emulator', current: '1', latest: '2', installId: 'android-sdk-update' }] },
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
    await expect(page.getByText('nova versão 37.0.3. Atualize pelo programa que o instalou neste computador.')).toBeVisible();
    await expect(page.getByText('nova versão 2.', { exact: false }).filter({ hasText: 'Versão 1' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Atualizar', exact: true })).toHaveCount(1);
    expect(await readFile(calls, 'utf8')).toBe('');
    await studio.getByRole('button', { name: 'Atualizar', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: /Aceitar|Aceito/ }).click();
    await expect.poll(async () => JSON.parse((await readFile(calls, 'utf8')) || '{}').id).toBe('android-studio-update');
  } finally { await app.close(); await rm(directory, { recursive: true, force: true }); }
});
