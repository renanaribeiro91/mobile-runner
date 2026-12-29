import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, realpath, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

test('o item pendente do download das dependências abre a seção e foca o campo do token', async () => {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-prereq-ui-')));
  const core = path.join(directory, 'core.mjs');
  await writeFile(core, `process.parentPort.on('message', ({ data: { id, channel } }) => {
    const answers = {
      'doctor.run': { prerequisites: [
        { id: 'git', status: 'ok', message: 'Git encontrado.' },
        { id: 'node', status: 'blocked', message: 'Node necessário.' },
        { id: 'registry', status: 'blocked', message: 'Sem acesso ao registro npm.', action: 'Informe o token do registro npm.' }] },
      'catalog.list': [], 'settings.get': { corporateCaFile: null },
      'prerequisites.catalog': { prerequisites: [] } };
    if (!Object.hasOwn(answers, channel)) return process.parentPort.postMessage({ id, ok: false, error: { code: 'COMMAND_INVALID' } });
    process.parentPort.postMessage({ id, ok: true, result: answers[channel] });
  });`);
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: directory, MR_CORE_ENTRY: core } });
  try {
    const page = await app.firstWindow();
    await page.getByRole('button', { name: /^Ajustes/ }).click();
    await page.getByRole('button', { name: 'Informar token' }).click();
    await expect(page.getByLabel('Token', { exact: true })).toBeFocused();
    await page.getByLabel('Token', { exact: true }).fill('token-de-teste');
    await expect(page.getByRole('button', { name: 'Salvar token' })).toBeEnabled();
  } finally { await app.close(); await rm(directory, { recursive: true, force: true }); }
});

test('o item pendente do certificado da empresa diz qual certificado falta e quem instala, sem campo no Runner', async () => {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-prereq-ca-')));
  const core = path.join(directory, 'core.mjs');
  await writeFile(core, `process.parentPort.on('message', ({ data: { id, channel } }) => {
    const answers = {
      'doctor.run': { prerequisites: [
        { id: 'git', status: 'ok', message: 'Git encontrado.' },
        { id: 'corporate-ca', status: 'warn', message: 'registry.example.com usa um certificado emitido por “Empresa CA”, que este computador não reconhece.', action: 'Peça à TI para instalar o certificado “Empresa CA” neste computador e verifique de novo.' }] },
      'catalog.list': [], 'settings.get': { corporateCaFile: null },
      'prerequisites.catalog': { prerequisites: [] } };
    if (!Object.hasOwn(answers, channel)) return process.parentPort.postMessage({ id, ok: false, error: { code: 'COMMAND_INVALID' } });
    process.parentPort.postMessage({ id, ok: true, result: answers[channel] });
  });`);
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: directory, MR_CORE_ENTRY: core } });
  try {
    const page = await app.firstWindow();
    await page.getByRole('button', { name: /^Ajustes/ }).click();
    await expect(page.getByText('registry.example.com usa um certificado emitido por “Empresa CA”, que este computador não reconhece.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Informar certificado' })).toHaveCount(0);
    await expect(page.locator('#certificate-title')).toHaveCount(0);
  } finally { await app.close(); await rm(directory, { recursive: true, force: true }); }
});

const installCore = finishJava => `process.parentPort.on('message', ({ data: { id, channel, payload } }) => {
    const answers = {
      'doctor.run': { prerequisites: [
        { id: 'jdk', status: 'blocked', message: 'Java ausente.', prerequisite: { code: 'JDK_REQUIRED', title: 'JDK 21', url: null, instructions: [], installId: 'jdk' } },
        { id: 'sdk', status: 'blocked', message: 'Android SDK ausente.', prerequisite: { code: 'ANDROID_SDK_REQUIRED', title: 'SDK', url: null, instructions: [], installId: 'android-sdk' } }] },
      'catalog.list': [], 'settings.get': { corporateCaFile: null },
      'prerequisites.catalog': { prerequisites: [] }, 'doctor.install': { id: payload?.id, status: 'started' } };
    if (!Object.hasOwn(answers, channel)) return process.parentPort.postMessage({ id, ok: false, error: { code: 'COMMAND_INVALID' } });
    const emit = body => process.parentPort.postMessage({ event: 'doctor.install', payload: { id: payload.id, ...body } });
    // The end of a cancelled install arrives before the answer to the cancel request.
    if (channel === 'doctor.install' && payload.action === 'cancel') { emit({ status: 'cancelled' }); return process.parentPort.postMessage({ id, ok: true, result: answers[channel] }); }
    process.parentPort.postMessage({ id, ok: true, result: answers[channel] });
    if (channel !== 'doctor.install') return;
    emit({ status: 'started', step: 'packages', percent: 40 });
    if (payload.id === 'jdk' && ${finishJava}) emit({ status: 'installed' });
  });`;

async function launchInstall(finishJava) {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-install-ui-')));
  const core = path.join(directory, 'core.mjs');
  await writeFile(core, installCore(finishJava));
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: directory, MR_CORE_ENTRY: core } });
  const page = await app.firstWindow();
  await page.getByRole('button', { name: /^Ajustes/ }).click();
  return { app, page, close: async () => { await app.close(); await rm(directory, { recursive: true, force: true }); } };
}

test('sem o Java, um clique instala Java e depois o Android SDK, só após aceitar os termos', async () => {
  const { page, close } = await launchInstall(true);
  try {
    const button = page.getByRole('button', { name: 'Instalar Java e Android SDK' });
    await expect(button).toBeEnabled();
    await button.click();
    const dialog = page.getByRole('dialog', { name: 'Termos do Android SDK' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Instalando' })).toHaveCount(0);
    await button.click();
    await dialog.getByRole('button', { name: 'Aceitar e instalar' }).click();
    await expect(page.getByRole('status').filter({ hasText: /^\s*Baixando e instalando… 40%/ }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Cancelar' }).first()).toBeVisible();
  } finally { await close(); }
});

test('cancelar durante a etapa do Java interrompe a sequência', async () => {
  const { page, close } = await launchInstall(false);
  try {
    await page.getByRole('button', { name: 'Instalar Java e Android SDK' }).click();
    await page.getByRole('dialog', { name: 'Termos do Android SDK' }).getByRole('button', { name: 'Aceitar e instalar' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Etapa 1 de 2, Java: Baixando e instalando… 40%' }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Cancelar' }).first().click();
    await expect(page.getByText('Instalação cancelada.').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Instalar Java e Android SDK' })).toBeEnabled();
    await expect(page.getByRole('status').filter({ hasText: 'Etapa 2' })).toHaveCount(0);
  } finally { await close(); }
});

test('Git: o instalador da Apple aberto fica em espera e só some quando o Git responde', async () => {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-git-ui-')));
  const core = path.join(directory, 'core.mjs');
  await writeFile(core, `let installs = 0;
  process.parentPort.on('message', ({ data: { id, channel, payload } }) => {
    const git = installs >= 2 ? { id: 'git', status: 'ok', message: 'Git encontrado.' }
      : { id: 'git', status: 'blocked', message: 'Git ausente.', prerequisite: { code: 'GIT_REQUIRED', title: 'Git', url: null, instructions: [], installId: 'git' } };
    const answers = { 'doctor.run': { prerequisites: [git] }, 'catalog.list': [], 'settings.get': { corporateCaFile: null },
      'prerequisites.catalog': { prerequisites: [] }, 'doctor.install': { id: 'git', status: 'started' } };
    if (!Object.hasOwn(answers, channel)) return process.parentPort.postMessage({ id, ok: false, error: { code: 'COMMAND_INVALID' } });
    process.parentPort.postMessage({ id, ok: true, result: answers[channel] });
    if (channel === 'doctor.install') { installs++; process.parentPort.postMessage({ event: 'doctor.install', payload: { id: 'git', status: 'waiting' } }); }
  });`);
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: directory, MR_CORE_ENTRY: core } });
  try {
    const page = await app.firstWindow();
    await page.getByRole('button', { name: /^Ajustes/ }).click();
    await page.getByRole('button', { name: 'Instalar Git' }).click();
    await expect(page.getByText('Conclua na janela que abriu; o Runner confere quando você voltar.')).toBeVisible();
    await expect(page.getByText('Git ausente.').first()).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.getByText('Git ausente.').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Instalar Git' })).toBeVisible();
    await page.getByRole('button', { name: 'Instalar Git' }).click();
    await expect(page.getByText('Conclua na janela que abriu; o Runner confere quando você voltar.')).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.getByText('Git ausente.')).toHaveCount(0);
  } finally { await app.close(); await rm(directory, { recursive: true, force: true }); }
});

test('Ajustes relê as ferramentas quando a rede volta, sem esperar o foco da janela', async () => {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-online-ui-')));
  const core = path.join(directory, 'core.mjs');
  const flag = path.join(directory, 'online');
  await writeFile(core, `import { existsSync } from 'node:fs';
  process.parentPort.on('message', ({ data: { id, channel } }) => {
    const git = existsSync(${JSON.stringify(flag)}) ? { id: 'git', status: 'ok', message: 'Git encontrado.' } : { id: 'git', status: 'blocked', message: 'Git ausente.', prerequisite: { code: 'GIT_REQUIRED', title: 'Git', url: null, instructions: [], installId: 'git' } };
    const answers = { 'doctor.run': { prerequisites: [git] }, 'catalog.list': [], 'settings.get': { corporateCaFile: null }, 'prerequisites.catalog': { prerequisites: [] } };
    if (!Object.hasOwn(answers, channel)) return process.parentPort.postMessage({ id, ok: false, error: { code: 'COMMAND_INVALID' } });
    process.parentPort.postMessage({ id, ok: true, result: answers[channel] });
  });`);
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: directory, MR_CORE_ENTRY: core } });
  try {
    const page = await app.firstWindow();
    await page.getByRole('button', { name: /^Ajustes/ }).click();
    await expect(page.getByText('Git ausente.').first()).toBeVisible();
    await writeFile(flag, '');
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(page.getByText('Git ausente.')).toHaveCount(0);
  } finally { await app.close(); await rm(directory, { recursive: true, force: true }); }
});

test('Com tudo pronto, Ajustes não verifica de novo sozinho ao voltar o foco ou a rede; o botão continua verificando', async () => {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-ready-ui-')));
  const core = path.join(directory, 'core.mjs');
  const calls = path.join(directory, 'calls');
  await writeFile(core, `import { appendFileSync } from 'node:fs';
  process.parentPort.on('message', ({ data: { id, channel } }) => {
    if (channel === 'doctor.run') appendFileSync(${JSON.stringify(calls)}, 'x');
    const answers = { 'doctor.run': { prerequisites: [{ id: 'git', status: 'ok', message: 'Git encontrado.' }] }, 'catalog.list': [], 'settings.get': { corporateCaFile: null }, 'prerequisites.catalog': { prerequisites: [] } };
    if (!Object.hasOwn(answers, channel)) return process.parentPort.postMessage({ id, ok: false, error: { code: 'COMMAND_INVALID' } });
    process.parentPort.postMessage({ id, ok: true, result: answers[channel] });
  });`);
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: directory, MR_CORE_ENTRY: core } });
  try {
    const page = await app.firstWindow();
    await page.getByRole('button', { name: /^Ajustes/ }).click();
    await expect(page.getByText('1 de 1 prontos')).toBeVisible();
    const before = (await readFile(calls, 'utf8')).length;
    await page.evaluate(() => { window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('online')); });
    await page.waitForTimeout(500);
    expect((await readFile(calls, 'utf8')).length).toBe(before);
    await page.getByRole('button', { name: 'Verificar de novo' }).click();
    await expect.poll(async () => (await readFile(calls, 'utf8')).length).toBe(before + 1);
  } finally { await app.close(); await rm(directory, { recursive: true, force: true }); }
});

test('Quando o núcleo não volta, a janela avisa uma vez e oferece Reabrir o Runner', async () => {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-core-stopped-ui-')));
  const core = path.join(directory, 'core.mjs');
  await writeFile(core, `process.parentPort.on('message', ({ data: { id, channel } }) => {
    const answers = { 'doctor.run': { prerequisites: [{ id: 'git', status: 'ok', message: 'Git encontrado.' }] }, 'catalog.list': [], 'settings.get': { corporateCaFile: null }, 'prerequisites.catalog': { prerequisites: [] } };
    if (!Object.hasOwn(answers, channel)) return process.parentPort.postMessage({ id, ok: false, error: { code: 'COMMAND_INVALID' } });
    process.parentPort.postMessage({ id, ok: true, result: answers[channel] });
    if (channel === 'doctor.run') process.parentPort.postMessage({ event: 'core.stopped' });
  });`);
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: directory, MR_CORE_ENTRY: core } });
  try {
    const page = await app.firstWindow();
    await page.getByRole('button', { name: /^Ajustes/ }).click();
    await expect(page.getByTestId('core-stopped')).toContainText('O Runner parou de responder e as sessões foram encerradas.');
    await expect(page.getByRole('button', { name: 'Reabrir o Runner' })).toBeVisible();
  } finally { await app.close(); await rm(directory, { recursive: true, force: true }); }
});

async function emulatorProgress(event, expected) {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-emulator-ui-')));
  const core = path.join(directory, 'core.mjs');
  await writeFile(core, `process.parentPort.on('message', ({ data: { id, channel, payload } }) => {
    const answers = { 'doctor.run': { prerequisites: [{ id: 'emulator', status: 'blocked', message: 'Emulador ausente.', prerequisite: { code: 'ANDROID_EMULATOR_REQUIRED', title: 'Emulador', url: null, instructions: [], installId: 'android-emulator' } }] },
      'catalog.list': [], 'settings.get': { corporateCaFile: null }, 'prerequisites.catalog': { prerequisites: [] }, 'doctor.install': { id: 'android-emulator', status: 'started' } };
    if (!Object.hasOwn(answers, channel)) return process.parentPort.postMessage({ id, ok: false, error: { code: 'COMMAND_INVALID' } });
    process.parentPort.postMessage({ id, ok: true, result: answers[channel] });
    if (channel === 'doctor.install') process.parentPort.postMessage({ event: 'doctor.install', payload: { id: 'android-emulator', status: 'started', step: 'emulator', detail: 'arm64-v8a-36_r01.zip', ...${JSON.stringify(event)} } });
  });`);
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: directory, MR_CORE_ENTRY: core } });
  try {
    const page = await app.firstWindow();
    await page.getByRole('button', { name: /^Ajustes/ }).click();
      await page.getByRole('button', { name: /Instalar.*emulador Android/ }).click();
    await page.getByRole('dialog', { name: 'Termos do Android SDK' }).getByRole('button', { name: 'Aceitar e instalar' }).click();
    await expect(page.getByRole('status').filter({ hasText: expected }).first()).toBeVisible();
    // biome-ignore lint/performance/useDomNodeTextContent: texto visível, como o usuário lê (innerText do Playwright)
    return await page.getByRole('status').first().innerText();
  } finally { await app.close(); await rm(directory, { recursive: true, force: true }); }
}

test('emulador: a etapa longa mostra o que já foi baixado, o total e a porcentagem', async () => {
  expect(await emulatorProgress({ receivedBytes: 327155712, totalBytes: 1805000000, percent: 18 }, 'Baixando o emulador… 312 MB de 1,7 GB (18%)')).toContain('312 MB de 1,7 GB (18%)');
});

test('emulador: sem o total, a etapa mostra só o que já foi baixado', async () => {
  expect(await emulatorProgress({ receivedBytes: 327155712 }, 'Baixando o emulador… 312 MB')).not.toContain(' de ');
});

test('emulador: a etapa da imagem do sistema tem nome próprio em português', async () => {
  expect(await emulatorProgress({ step: 'system-image', receivedBytes: 327155712, totalBytes: 1805000000, percent: 18 }, 'Baixando a imagem do sistema… 312 MB de 1,7 GB (18%)')).toContain('Baixando a imagem do sistema');
});

test('verificação pedida durante outra roda uma só vez, logo depois da primeira', async () => {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-recheck-ui-')));
  const core = path.join(directory, 'core.mjs');
  const gate = path.join(directory, 'gate');
  const calls = path.join(directory, 'calls');
  await writeFile(core, `import fs from 'node:fs';
  let runs = 0;
  process.parentPort.on('message', ({ data: { id, channel } }) => {
    const answers = { 'doctor.run': { prerequisites: [{ id: 'git', status: 'ok', message: 'Git encontrado.' }] },
      'catalog.list': [], 'settings.get': { corporateCaFile: null }, 'prerequisites.catalog': { prerequisites: [] } };
    if (!Object.hasOwn(answers, channel)) return process.parentPort.postMessage({ id, ok: false, error: { code: 'COMMAND_INVALID' } });
    const answer = () => process.parentPort.postMessage({ id, ok: true, result: answers[channel] });
    if (channel !== 'doctor.run') return answer();
    fs.writeFileSync(${JSON.stringify(calls)}, String(++runs));
    if (runs > 1) return answer();
    for (let i = 0; i < 2; i++) process.parentPort.postMessage({ event: 'doctor.install', payload: { id: 'git', status: 'installed' } });
    const wait = setInterval(() => { if (fs.existsSync(${JSON.stringify(gate)})) { clearInterval(wait); answer(); } }, 20);
  });`);
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: directory, MR_CORE_ENTRY: core } });
  const count = async () => Number(await readFile(calls, 'utf8').catch(() => '0'));
  try {
    const page = await app.firstWindow();
    await page.getByRole('button', { name: /^Ajustes/ }).click();
    await expect.poll(count).toBe(1);
    await page.waitForTimeout(500);
    expect(await count()).toBe(1);
    await writeFile(gate, '');
    await expect.poll(count).toBe(2);
    await page.waitForTimeout(500);
    expect(await count()).toBe(2);
  } finally { await app.close(); await rm(directory, { recursive: true, force: true }); }
});

test('uma verificação que roda sozinha não mexe na tela: o botão de instalar continua o mesmo e clicável', async () => {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-checking-ui-')));
  const core = path.join(directory, 'core.mjs');
  const gate = path.join(directory, 'gate');
  await writeFile(core, `import fs from 'node:fs';
  let runs = 0;
  process.parentPort.on('message', ({ data: { id, channel } }) => {
    const answers = { 'doctor.run': { prerequisites: [{ id: 'jdk', status: 'blocked', message: 'Java ausente.', prerequisite: { code: 'JDK_REQUIRED', title: 'JDK 21', url: null, instructions: [], installId: 'jdk' } }] },
      'catalog.list': [], 'settings.get': { corporateCaFile: null }, 'prerequisites.catalog': { prerequisites: [] } };
    if (!Object.hasOwn(answers, channel)) return process.parentPort.postMessage({ id, ok: false, error: { code: 'COMMAND_INVALID' } });
    const answer = () => process.parentPort.postMessage({ id, ok: true, result: answers[channel] });
    if (channel === 'doctor.run') fs.writeFileSync(${JSON.stringify(gate + '.runs')}, String(++runs));
    if (channel !== 'doctor.run' || runs === 1) return answer();
    const wait = setInterval(() => { if (fs.existsSync(${JSON.stringify(gate)})) { clearInterval(wait); answer(); } }, 20);
  });`);
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: directory, MR_CORE_ENTRY: core } });
  try {
    const page = await app.firstWindow();
    await page.getByRole('button', { name: /^Ajustes/ }).click();
    const install = page.locator('.install-tool button').first();
    // Opening Ajustes checks again; that second check waits for the gate.
    await expect.poll(async () => Number(await readFile(gate + '.runs', 'utf8').catch(() => '0'))).toBeGreaterThan(1);
    await expect(install).toHaveText('Instalar Java');
    await expect(install).toBeEnabled();
    await expect(page.getByText('Verificando…')).toHaveCount(0);
    // Only the check the person asks for says it is running, on its own button.
    await page.getByRole('button', { name: 'Verificar de novo' }).click();
    await expect(page.getByRole('button', { name: 'Verificando…' })).toBeDisabled();
    await expect(install).toBeEnabled();
    await writeFile(gate, '');
    await expect(page.getByRole('button', { name: 'Verificar de novo' })).toBeEnabled();
  } finally { await app.close(); await rm(directory, { recursive: true, force: true }); }
});

test('aceleração do emulador e unzip ficam no grupo do Android, não em Rede e segurança', async () => {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-prereq-android-')));
  const core = path.join(directory, 'core.mjs');
  await writeFile(core, `process.parentPort.on('message', ({ data: { id, channel } }) => {
    const answers = {
      'doctor.run': { prerequisites: [
        { id: 'git', status: 'ok', message: 'Git encontrado.' },
        { id: 'acceleration', status: 'warn', message: 'Aceleração indisponível.' },
        { id: 'unzip', status: 'missing', message: 'unzip não encontrado.' }] },
      'catalog.list': [], 'settings.get': { corporateCaFile: null },
      'prerequisites.catalog': { prerequisites: [] } };
    if (!Object.hasOwn(answers, channel)) return process.parentPort.postMessage({ id, ok: false, error: { code: 'COMMAND_INVALID' } });
    process.parentPort.postMessage({ id, ok: true, result: answers[channel] });
  });`);
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: directory, MR_CORE_ENTRY: core } });
  try {
    const page = await app.firstWindow();
    await page.getByRole('button', { name: /^Ajustes/ }).click();
    const android = page.locator('.check-group', { has: page.getByRole('heading', { name: 'Para rodar no Android' }) });
    await expect(android).toContainText('Aceleração do emulador');
    await expect(android).toContainText('unzip');
    await expect(page.getByRole('heading', { name: 'Rede e segurança' })).toHaveCount(0);
  } finally { await app.close(); await rm(directory, { recursive: true, force: true }); }
});

test('Java lento para responder: a linha pede Verificar de novo, não oferece instalar Java e o SDK não traz o Java junto', async () => {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-prereq-slow-')));
  const core = path.join(directory, 'core.mjs');
  await writeFile(core, `process.parentPort.on('message', ({ data: { id, channel } }) => {
    const answers = {
      'doctor.run': { prerequisites: [
        { id: 'jdk', status: 'warn', code: 'JAVA_SLOW', message: 'O Java demorou para responder.', action: 'Use Verificar de novo em instantes.', prerequisite: null },
        { id: 'sdk', status: 'blocked', message: 'Android SDK ausente.', prerequisite: { code: 'ANDROID_SDK_REQUIRED', title: 'SDK', url: null, instructions: [], installId: 'android-sdk' } }] },
      'catalog.list': [], 'settings.get': { corporateCaFile: null },
      'prerequisites.catalog': { prerequisites: [] } };
    if (!Object.hasOwn(answers, channel)) return process.parentPort.postMessage({ id, ok: false, error: { code: 'COMMAND_INVALID' } });
    process.parentPort.postMessage({ id, ok: true, result: answers[channel] });
  });`);
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: directory, MR_CORE_ENTRY: core } });
  try {
    const page = await app.firstWindow();
    await page.getByRole('button', { name: /^Ajustes/ }).click();
    await expect(page.getByRole('button', { name: 'Verificar de novo' }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /Instalar Java/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Instalar Android SDK' })).toBeVisible();
  } finally { await app.close(); await rm(directory, { recursive: true, force: true }); }
});

test('Android SDK sem as ferramentas de linha de comando: aviso com o botão Atualizar, sem pedir termos nem oferecer instalar o SDK', async () => {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-prereq-cmdline-')));
  const core = path.join(directory, 'core.mjs');
  await writeFile(core, `import { appendFileSync } from 'node:fs';
    process.parentPort.on('message', ({ data: { id, channel, payload } }) => {
    if (channel === 'doctor.install') appendFileSync(${JSON.stringify(path.join(directory, 'installs.jsonl'))}, JSON.stringify(payload) + '\\n');
    const answers = {
      'doctor.run': { prerequisites: [
        { id: 'sdk', status: 'warn', code: 'SDK_TOOLS_OUTDATED', message: 'Android SDK encontrado. Falta atualizar as ferramentas de linha de comando.', action: 'Use o botão Atualizar.', prerequisite: { code: 'ANDROID_CMDLINE_TOOLS_REQUIRED', title: 'Ferramentas de linha de comando', url: null, instructions: [], installId: 'android-cmdline-tools' } }] },
      'doctor.install': { id: 'android-cmdline-tools', status: 'started' },
      'catalog.list': [], 'settings.get': { corporateCaFile: null },
      'prerequisites.catalog': { prerequisites: [] } };
    if (!Object.hasOwn(answers, channel)) return process.parentPort.postMessage({ id, ok: false, error: { code: 'COMMAND_INVALID' } });
    process.parentPort.postMessage({ id, ok: true, result: answers[channel] });
  });`);
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: directory, MR_CORE_ENTRY: core } });
  try {
    const page = await app.firstWindow();
    await page.getByRole('button', { name: /^Ajustes/ }).click();
    await expect(page.getByText('Android SDK encontrado. Falta atualizar as ferramentas de linha de comando.')).toBeVisible();
    await expect(page.getByText('Atenção').first()).toBeVisible();
    await expect(page.getByRole('button', { name: /^Instalar/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Atualizar', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect.poll(async () => (await readFile(path.join(directory, 'installs.jsonl'), 'utf8').catch(() => '')).trim()).toContain('"id":"android-cmdline-tools"');
    expect((await readFile(path.join(directory, 'installs.jsonl'), 'utf8')).includes('acceptLicenses')).toBe(false);
  } finally { await app.close(); await rm(directory, { recursive: true, force: true }); }
});

test('computador novo: a pessoa escolhe o que instalar, na ordem certa, aceita os termos uma vez e uma falha não para o resto', async () => {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-all-ui-')));
  const core = path.join(directory, 'core.mjs'), calls = path.join(directory, 'calls.txt');
  await writeFile(core, `import { appendFileSync } from 'node:fs';
  const done = new Set();
  const item = (id, installId, extra = {}) => done.has(installId) ? { id, status: 'ok', message: id + ' pronto.' } : { id, status: 'missing', message: id + ' ausente.', prerequisite: { code: 'X', title: id, url: 'https://example.com/' + id, instructions: [], installId }, ...extra };
  process.parentPort.on('message', ({ data: { id, channel, payload } }) => {
    const answers = { 'doctor.run': { prerequisites: [item('emulator', 'android-emulator'), item('sdk', 'android-sdk'), item('jdk', 'jdk', { version: '17' }), item('git', 'git'), { id: 'npm', status: 'ok', message: 'npm pronto.' }, item('android-studio', 'android-studio', { status: 'warn', optional: true })] },
      'catalog.list': [], 'settings.get': { corporateCaFile: null }, 'prerequisites.catalog': { prerequisites: [] }, 'doctor.install': { id: payload?.id, status: 'started' } };
    if (!Object.hasOwn(answers, channel)) return process.parentPort.postMessage({ id, ok: false, error: { code: 'COMMAND_INVALID' } });
    process.parentPort.postMessage({ id, ok: true, result: answers[channel] });
    if (channel !== 'doctor.install') return;
    appendFileSync(${JSON.stringify(calls)}, JSON.stringify(payload) + '\\n');
    const status = payload.id === 'git' ? 'failed' : 'installed';
    if (status === 'installed') done.add(payload.id);
    setTimeout(() => process.parentPort.postMessage({ event: 'doctor.install', payload: { id: payload.id, status, ...(status === 'failed' ? { code: 'SYSTEM_INSTALLER_MISSING' } : {}) } }), 150);
  });`);
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: directory, MR_CORE_ENTRY: core } });
  try {
    const page = await app.firstWindow();
    await page.getByRole('button', { name: /^Ajustes/ }).click();
    await expect(page.getByText('1 de 5 prontos')).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: 'Android Studio' }).getByText('Opcional', { exact: true })).toBeVisible();
    if (process.env.MR_SHOT) await page.screenshot({ path: process.env.MR_SHOT.replace('.png', '-antes.png'), fullPage: true });
    await page.getByRole('button', { name: 'Instalar o que falta (5)' }).click();
    const dialog = page.getByRole('dialog', { name: 'O que instalar?' }), box = name => dialog.getByRole('checkbox', { name });
    // What is owed comes marked, what is optional does not, and Java stays while something of Android goes in.
    await expect(box('Git')).toBeChecked();
    await expect(box(/Android Studio/)).not.toBeChecked();
    await expect(box(/Java 17/)).toBeDisabled();
    if (process.env.MR_SHOT) await page.screenshot({ path: process.env.MR_SHOT.replace('.png', '-escolha.png') });
    await box('Emulador Android').uncheck();
    await box('Android SDK').uncheck();
    await expect(box('Java 17')).toBeEnabled();
    await expect(dialog.getByText('Contrato de Licença', { exact: false })).toHaveCount(0);
    await box('Git').uncheck();
    await box('Java 17').uncheck();
    await expect(dialog.getByRole('button', { name: 'Instalar', exact: true })).toBeDisabled();
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    await page.getByRole('button', { name: 'Instalar o que falta (5)' }).click();
    await box('Emulador Android').uncheck();
    await dialog.getByRole('button', { name: 'Aceitar e instalar' }).click();
    await expect(page.getByRole('status').filter({ hasText: /Instalando \d de 3/ })).toBeVisible();
    await expect(page.getByText('3 de 5 prontos')).toBeVisible();
    await page.getByRole('button', { name: 'Instalar o que falta (3)' }).click();
    await box('Git').uncheck();
    await box(/Android Studio/).check();
    await dialog.getByRole('button', { name: 'Aceitar e instalar' }).click();
    await expect(page.getByText('5 de 6 prontos')).toBeVisible();
    await expect(page.getByRole('button', { name: /Instalar o que falta/ })).toHaveCount(0);
    await expect(page.getByText(/Este sistema não tem um instalador/).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ver como instalar' })).toHaveAttribute('href', 'https://example.com/git');
    expect((await page.getByText('git ausente.').boundingBox()).height).toBeLessThan(40);
    const asked = (await readFile(calls, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
    expect(asked).toEqual([{ id: 'git' }, { id: 'jdk', version: '17' }, { id: 'android-sdk', acceptLicenses: true }, { id: 'android-emulator', acceptLicenses: true }, { id: 'android-studio', acceptLicenses: true }]);
    if (process.env.MR_SHOT) await page.screenshot({ path: process.env.MR_SHOT });
  } finally { await app.close(); await rm(directory, { recursive: true, force: true }); }
});

test('Instalar o que falta: sair de Ajustes não interrompe, cancelar para a fila e cada linha mostra o que aconteceu com ela', async () => {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-fila-ui-')));
  const core = path.join(directory, 'core.mjs'), calls = path.join(directory, 'calls.txt');
  await writeFile(core, `import { appendFileSync } from 'node:fs';
  const done = new Set();
  const item = (id, installId) => done.has(installId) ? { id, status: 'ok', message: id + ' pronto.' } : { id, status: 'missing', message: id + ' ausente.', prerequisite: { code: 'X', title: id, url: 'https://example.com/' + id, instructions: [], installId } };
  process.parentPort.on('message', ({ data: { id, channel, payload } }) => {
    const answers = { 'doctor.run': { prerequisites: [item('git', 'git'), item('jdk', 'jdk'), item('sdk', 'android-sdk')] }, 'catalog.list': [], 'settings.get': { corporateCaFile: null }, 'prerequisites.catalog': { prerequisites: [] }, 'doctor.updates': { updates: [] }, 'doctor.install': { id: payload?.id, status: 'started' } };
    if (!Object.hasOwn(answers, channel)) return process.parentPort.postMessage({ id, ok: false, error: { code: 'COMMAND_INVALID' } });
    process.parentPort.postMessage({ id, ok: true, result: answers[channel] });
    if (channel !== 'doctor.install') return;
    appendFileSync(${JSON.stringify(calls)}, payload.id + ' ' + (payload.action ?? 'install') + '\\n');
    const tell = status => process.parentPort.postMessage({ event: 'doctor.install', payload: { id: payload.id, status } });
    if (payload.action === 'cancel') return tell('cancelled');
    if (payload.id === 'git') setTimeout(() => { done.add('git'); tell('installed'); }, 1200);
  });`);
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: directory, MR_CORE_ENTRY: core } });
  try {
    const page = await app.firstWindow(), settings = page.getByRole('button', { name: /^Ajustes/ });
    await settings.click();
    await page.getByRole('button', { name: 'Instalar o que falta (3)' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Aceitar e instalar' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Instalando 1 de 3' })).toBeVisible();
    await page.getByRole('button', { name: /^Projetos/ }).first().click();
    await expect.poll(async () => readFile(calls, 'utf8')).toContain('jdk install');
    await settings.click();
    await expect(page.getByRole('status').filter({ hasText: 'Instalando 2 de 3' })).toBeVisible();
    await expect(page.getByText('1 de 3 prontos')).toBeVisible();
    await page.getByRole('button', { name: /^Cancelar/ }).first().click();
    await expect(page.getByRole('status').filter({ hasText: /Instalando \d de 3/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Instalar o que falta (2)' })).toBeVisible();
    expect(await readFile(calls, 'utf8')).toBe('git install\njdk install\njdk cancel\n');
  } finally { await app.close(); await rm(directory, { recursive: true, force: true }); }
});

test('Termos do Xcode: a pessoa lê e aceita no Runner, e a linha diz que o Mac pede a senha', async () => {
  test.skip(process.platform !== 'darwin', 'o Xcode só existe no macOS');
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-termos-ui-')));
  const core = path.join(directory, 'core.mjs'), calls = path.join(directory, 'calls.txt');
  await writeFile(core, `import { writeFileSync } from 'node:fs';
  let accepted = false;
  process.parentPort.on('message', ({ data: { id, channel, payload } }) => {
    const xcode = accepted ? { id: 'xcode', status: 'ok', message: 'Xcode disponível.' } : { id: 'xcode', status: 'missing', code: 'XCODE_LICENSE_REQUIRED', message: 'A Apple pede para aceitar os termos.', prerequisite: { code: 'XCODE_REQUIRED', title: 'Xcode', url: 'https://example.com', instructions: [], installId: 'xcode-terms' } };
    const answers = { 'doctor.run': { prerequisites: [xcode] }, 'catalog.list': [], 'settings.get': { corporateCaFile: null }, 'prerequisites.catalog': { prerequisites: [] }, 'doctor.updates': { updates: [] }, 'doctor.install': { id: payload?.id, status: 'started' } };
    if (!Object.hasOwn(answers, channel)) return process.parentPort.postMessage({ id, ok: false, error: { code: 'COMMAND_INVALID' } });
    process.parentPort.postMessage({ id, ok: true, result: answers[channel] });
    if (channel !== 'doctor.install') return;
    writeFileSync(${JSON.stringify(calls)}, JSON.stringify(payload));
    const tell = event => process.parentPort.postMessage({ event: 'doctor.install', payload: { id: payload.id, ...event } });
    tell({ status: 'started', step: 'password' });
    setTimeout(() => { accepted = true; tell({ status: 'installed' }); }, 1500);
  });`);
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: directory, MR_CORE_ENTRY: core } });
  try {
    const page = await app.firstWindow();
    await page.getByRole('button', { name: /^Ajustes/ }).click();
    const button = page.getByRole('button', { name: 'Aceitar os termos do Xcode' }), dialog = page.getByRole('dialog', { name: 'Termos do Xcode' });
    await button.click();
    await expect(dialog.getByRole('link', { name: 'Ler os termos do Xcode' })).toHaveAttribute('href', 'https://www.apple.com/legal/sla/docs/xcode.pdf');
    if (process.env.MR_SHOT) await page.screenshot({ path: process.env.MR_SHOT });
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    expect(await readFile(calls, 'utf8').catch(() => 'nada')).toBe('nada');
    await button.click();
    await dialog.getByRole('button', { name: 'Aceitar', exact: true }).click();
    const waiting = page.getByRole('status').filter({ hasText: 'Aguardando a senha do Mac…' });
    await expect(waiting).toBeVisible();
    expect((await waiting.boundingBox()).height).toBeLessThan(40);
    if (process.env.MR_SHOT) await page.screenshot({ path: process.env.MR_SHOT });
    await expect(page.getByText('1 de 1 prontos')).toBeVisible();
    await expect(button).toHaveCount(0);
    expect(JSON.parse(await readFile(calls, 'utf8'))).toEqual({ id: 'xcode-terms', acceptLicenses: true });
  } finally { await app.close(); await rm(directory, { recursive: true, force: true }); }
});
