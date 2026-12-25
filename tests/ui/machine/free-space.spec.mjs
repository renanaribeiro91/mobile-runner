import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const GB = 1024 ** 3, MB = 1024 ** 2;
const usage = {
  sessions: { bytes: 2.1 * GB, freed: 2.1 * GB }, artifacts: { bytes: 2.4 * GB, freed: 0.6 * GB }, oldVersions: { bytes: 4.3 * GB, freed: 4.3 * GB },
  dependencies: { bytes: 9.8 * GB, freed: 9.8 * GB }, installerCaches: { bytes: 2.9 * GB, freed: 0, blocked: 'live-session' }, gitCache: { bytes: 600 * MB, freed: 0, blocked: 'live-session' },
  nodeRuntimes: { bytes: 190 * MB, freed: 0, blocked: 'live-session' }, androidSdk: { bytes: 6.2 * GB, freed: 0, blocked: 'live-session' }, androidEmulator: { bytes: 0, freed: 0 }, jdks: { bytes: 0, freed: 0 }, iosTools: { bytes: 360 * MB, freed: 0, blocked: 'live-session' },
  sessionRecords: { bytes: 12 * MB, freed: 8 * MB }, evidence: { bytes: 4.4 * GB, freed: 4.4 * GB }, workingCopies: { bytes: 700 * MB, freed: 500 * MB },
};
const nothing = Object.fromEntries(Object.keys(usage).map(id => [id, { bytes: 0, freed: 0 }]));

async function launch(core, { size, userAgent } = {}) {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-free-space-')));
  const file = path.join(directory, 'core.mjs');
  await writeFile(file, core);
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: directory, MR_CORE_ENTRY: file } });
  if (userAgent) await app.context().addInitScript(agent => Object.defineProperty(navigator, 'userAgent', { get: () => agent }), userAgent);
  const page = await app.firstWindow();
  await page.waitForURL(/^runner:/);
  if (userAgent) await page.reload();
  if (size) await page.setViewportSize(size);
  await page.getByRole('button', { name: /^Ajustes/ }).click();
  return { app, page, close: async () => { await app.close(); await rm(directory, { recursive: true, force: true }); } };
}

const answering = (groups, prune, disk = 'ok') => `const usage = ${JSON.stringify(groups)}; const pruned = [];
  process.parentPort.on('message', ({ data: { id, channel, payload } }) => {
    if (channel === 'cache.prune') pruned.push(payload.groups);
    const answers = { 'doctor.run': { prerequisites: [{ id: '${disk === 'ok' ? 'git' : 'disk'}', status: '${disk === 'ok' ? 'ok' : 'warn'}', message: 'Verificado.' }] }, 'catalog.list': [], 'settings.get': { corporateCaFile: null },
      'prerequisites.catalog': { prerequisites: [] }, 'cache.estimate': { bytesFreed: 0, groups: Object.fromEntries(payload?.groups?.map(group => [group, usage[group]]) ?? []), failed: [], kept: payload?.groups?.includes('workingCopies') ? [{ group: 'workingCopies', repositoryId: 'app-a', reason: 'UNSAVED' }] : [] },
      'cache.prune': ${JSON.stringify(prune ?? {})} };
    if (!Object.hasOwn(answers, channel)) return process.parentPort.postMessage({ id, ok: false, error: { code: 'COMMAND_INVALID' } });
    const sent = channel === 'cache.prune' ? { ...answers[channel], asked: pruned.at(-1) } : answers[channel];
    process.parentPort.postMessage({ id, ok: true, result: sent });
  });`;

test('Liberar espaço lista só escolhas de produto, soma os grupos e a confirmação explica o que sai, o que é refeito e o que fica', async () => {
  const { page, close } = await launch(answering(usage, { bytesFreed: 12.7 * GB, groups: {}, failed: [{ group: 'dependencies', name: 'deps/x', code: 'EPERM' }] }));
  try {
    await page.locator('summary', { hasText: 'Liberar espaço' }).click();
    const list = page.getByRole('list', { name: 'O que o Runner ocupa' });
    await expect(list.getByRole('listitem').filter({ hasText: 'Dependências dos projetos' })).toContainText('13,3 GB');
    await expect(list.getByRole('listitem').filter({ hasText: 'Versões do Node' })).toContainText('190 MB');
    await expect(list.getByRole('listitem').filter({ hasText: 'Android' })).toContainText('6,2 GB');
    await expect(list.getByRole('listitem').filter({ hasText: 'Registros e gravações das sessões' })).toContainText('4,4 GB');
    await expect(list.getByRole('listitem').filter({ hasText: 'Registros e gravações das sessões' })).toContainText('As sessões encerradas somem da lista de Sessões.');
    await expect(list.getByRole('listitem').filter({ hasText: 'Cópias do Live Reload' })).toContainText('Fica: Projeto, tem alterações suas.');
    await expect(list.getByRole('listitem').filter({ hasText: 'Cópias do Live Reload' })).toContainText('A próxima execução com Live Reload usa a pasta do projeto.');
    // Só aparece o que dá para liberar: o app e as configurações não são uma escolha e não ocupam linha.
    await expect(list.getByRole('listitem').filter({ hasText: /^Runner/ })).toHaveCount(0);
    expect(await list.getByRole('listitem').count()).toBe(await list.getByRole('checkbox').count());
    await expect(list).not.toContainText('Sobras de versões antigas');
    for (const internal of ['Versões antigas do Runner', 'Apps gerados antigos', 'Cópias das sessões paradas', 'Pacotes baixados', 'Cópias Git do Runner', 'Android SDK do Runner', 'Java do Runner']) await expect(list).not.toContainText(internal);
    await expect(page.getByText(/apaga sozinho/)).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: 'Android' })).toBeDisabled();
    await expect(page.getByRole('checkbox', { name: 'Dependências dos projetos' })).not.toBeChecked();
    for (const name of ['Registros e gravações das sessões', 'Cópias do Live Reload']) await expect(page.getByRole('checkbox', { name })).toBeEnabled();
    await expect(page.getByRole('button', { name: /^Liberar \d/ })).toHaveCount(0);
    await expect(page.getByText('Marque o que quer liberar.')).toBeVisible();
    await page.getByRole('checkbox', { name: 'Dependências dos projetos' }).check();
    await page.getByRole('button', { name: 'Liberar 9,8 GB' }).click();
    const dialog = page.getByRole('dialog');
    const sent = dialog.getByRole('list', { name: 'O que será apagado' });
    await expect(sent).toContainText('Dependências dos projetos');
    await expect(sent).toContainText('A próxima execução de cada projeto baixa tudo de novo e demora mais.');
    await expect(sent).not.toContainText('Versões do Node');
    await expect(dialog).toContainText('Ficam: sessões em andamento, cópias com alterações suas, o app, as configurações e as senhas salvas.');
    await expect(dialog).toContainText('Não dá para desfazer.');
    await dialog.getByRole('button', { name: 'Liberar 9,8 GB' }).click();
    await expect(page.getByText('12,7 GB liberados.')).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: 'Dependências dos projetos: deps/x continua ocupando espaço porque o sistema negou a permissão (EPERM).' })).toBeVisible();
  } finally { await close(); }
});

for (const [system, userAgent, visible] of [['Linux', 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36', false], ['macOS', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0 Safari/537.36', true]]) {
  test(`iPhone ${visible ? 'aparecem' : 'não aparecem'} em Liberar espaço no ${system}`, async () => {
    const { page, close } = await launch(answering(usage), { userAgent });
    try {
      await page.locator('summary', { hasText: 'Liberar espaço' }).click();
      const list = page.getByRole('list', { name: 'O que o Runner ocupa' });
      await expect(list).toContainText('Dependências dos projetos');
      await expect(list.getByRole('listitem').filter({ hasText: /^iPhone/ })).toHaveCount(visible ? 1 : 0);
      if (visible) await expect(list).toContainText('CocoaPods e o app de controle que o Runner coloca no iPhone e no Simulador.');
      if (!visible) await expect(list).not.toContainText(/CocoaPods|WebDriverAgent/);
    } finally { await close(); }
  });
}

test('Cada grupo mostra Calculando… até o seu tamanho chegar, sem travar os outros', async () => {
  const core = answering(usage).replace("process.parentPort.postMessage({ id, ok: true, result: sent });", "setTimeout(() => process.parentPort.postMessage({ id, ok: true, result: sent }), payload?.groups?.[0] === 'dependencies' ? 4000 : 0);");
  const { page, close } = await launch(core);
  try {
    await page.locator('summary', { hasText: 'Liberar espaço' }).click();
    const list = page.getByRole('list', { name: 'O que o Runner ocupa' });
    await expect(list.getByRole('listitem').filter({ hasText: 'Versões do Node' })).toContainText('190 MB');
    await expect(list.getByRole('listitem').filter({ hasText: 'Dependências dos projetos' })).toContainText('Calculando…');
    await expect(list.getByRole('listitem').filter({ hasText: 'Dependências dos projetos' })).toContainText('13,3 GB', { timeout: 8000 });
  } finally { await close(); }
});

test('Liberar espaço sem nada para liberar mostra só a frase, sem linhas que não liberam', async () => {
  const { page, close } = await launch(answering({ ...nothing, evidence: { ...usage.evidence, freed: 0 } }));
  try {
    await page.locator('summary', { hasText: 'Liberar espaço' }).click();
    await expect(page.getByText('Não há nada para liberar agora.')).toBeVisible();
    await expect(page.getByRole('list', { name: 'O que o Runner ocupa' }).getByRole('listitem')).toHaveCount(0);
    await expect(page.locator('#free-space-run')).toHaveCount(0);
  } finally { await close(); }
});

test('Disco quase cheio sem dados do Runner para liberar explica onde liberar', async () => {
  const { page, close } = await launch(answering(nothing, undefined, 'warn'));
  try {
    await expect(page.getByText('O disco está quase cheio, mas os dados do Runner já estão limpos. Libere espaço em outros arquivos ou programas.')).toBeVisible();
    await expect(page.locator('#free-space-run')).toHaveCount(0);
  } finally { await close(); }
});

for (const [name, size] of [['420', { width: 420, height: 2100 }], ['1280', { width: 1280, height: 2100 }]]) {
  test(`Prints de Liberar espaço em ${name} px, claro e escuro`, async () => {
    const { page, close } = await launch(answering(usage, { bytesFreed: 0, groups: {}, failed: [] }), { size });
    const dir = process.env.FREE_SPACE_SHOTS ?? await mkdtemp(path.join(os.tmpdir(), 'runner-free-space-shots-'));
    try {
      await page.locator('summary', { hasText: 'Liberar espaço' }).click();
      await expect(page.getByRole('list', { name: 'O que o Runner ocupa' })).toContainText('13,3 GB');
      for (const [theme, button] of [['escuro', 'Tema escuro'], ['claro', 'Tema claro']]) {
        await page.getByRole('group', { name: 'Tema' }).getByRole('button', { name: button }).click();
        await page.locator('.free-space').scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${dir}/lista-${name}-${theme}.png` });
        await page.getByRole('checkbox', { name: 'Dependências dos projetos' }).check();
        await page.getByRole('button', { name: /^Liberar \d/ }).click();
        await page.getByRole('dialog').screenshot({ path: `${dir}/confirmacao-${name}-${theme}.png` });
        await page.keyboard.press('Escape');
      }
    } finally { await close(); if (!process.env.FREE_SPACE_SHOTS) await rm(dir, { recursive: true, force: true }); }
  });
}

test('Liberar espaço diz o que bloqueia pelo nome do projeto, leva para Sessões e mede de novo quando a sessão termina', async () => {
  const core = `let busy = true; let first = true;
    const usage = (groups) => Object.fromEntries(groups.map(group => [group, group === 'dependencies' ? { bytes: 1073741824, freed: busy ? 0 : 1073741824, ...(busy ? { blocked: 'live-session' } : {}) } : { bytes: 0, freed: 0 }]));
    process.parentPort.on('message', ({ data: { id, channel, payload } }) => {
      const answers = { 'doctor.run': { prerequisites: [{ id: 'git', status: 'ok', message: 'Verificado.' }] }, 'catalog.list': [{ id: 'loja', manifest: { displayName: 'Loja' } }], 'settings.get': {}, 'prerequisites.catalog': { prerequisites: [] },
        'session.list': [], 'cache.estimate': { bytesFreed: 0, groups: usage(payload?.groups ?? []), failed: [], blockedBy: busy ? [{ id: 'a', repositoryId: 'loja', state: 'RUNNING', uncertain: false }] : [] } };
      if (!Object.hasOwn(answers, channel)) return process.parentPort.postMessage({ id, ok: false, error: { code: 'COMMAND_INVALID' } });
      process.parentPort.postMessage({ id, ok: true, result: answers[channel] });
      if (channel === 'cache.estimate' && first) { first = false; setTimeout(() => { busy = false; process.parentPort.postMessage({ event: 'session.changed', payload: { id: 'a', state: 'STOPPED' } }); }, 2500); }
    });`;
  const { page, close } = await launch(core);
  try {
    await page.locator('summary', { hasText: 'Liberar espaço' }).click();
    const blockers = page.getByTestId('free-space-blockers');
    await expect(blockers).toContainText('Em andamento: Loja.');
    await expect(blockers).toContainText('Dependências dos projetos fica disponível quando ela parar.');
    await expect(blockers.getByRole('button', { name: 'Ver sessões' })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Dependências dos projetos' })).toBeDisabled();
    await expect(blockers).toHaveCount(0, { timeout: 10000 });
    await expect(page.getByRole('checkbox', { name: 'Dependências dos projetos' })).toBeEnabled();
  } finally { await close(); }
});

test('Cada item removível pode ser marcado e liberado: registros das sessões e cópias do Live Reload', async () => {
  const core = answering(usage, {}).replace("'cache.prune': {}", "'cache.prune': { bytesFreed: (payload?.groups?.length ?? 0) * 1024 ** 3, groups: {}, failed: [] }");
  const { page, close } = await launch(core);
  try {
    await page.locator('summary', { hasText: 'Liberar espaço' }).click();
    for (const [name, freed] of [['Registros e gravações das sessões', '2 GB'], ['Cópias do Live Reload', '1 GB']]) {
      await page.getByRole('checkbox', { name }).check();
      await page.getByRole('button', { name: /^Liberar \d/ }).click();
      await expect(page.getByRole('dialog').getByRole('list', { name: 'O que será apagado' })).toContainText(name);
      await page.getByRole('dialog').getByRole('button', { name: /^Liberar \d/ }).click();
      await expect(page.getByText(`${freed} liberados.`)).toBeVisible();
      await page.getByRole('checkbox', { name }).uncheck();
    }
  } finally { await close(); }
});

test('Item sem nada que possa sair não aparece: cópia com alterações suas não vira uma linha que não libera', async () => {
  const { page, close } = await launch(answering({ ...nothing, workingCopies: { bytes: 700 * MB, freed: 0 } }));
  try {
    await page.locator('summary', { hasText: 'Liberar espaço' }).click();
    await expect(page.getByText('Não há nada para liberar agora.')).toBeVisible();
    await expect(page.getByRole('list', { name: 'O que o Runner ocupa' }).getByRole('listitem')).toHaveCount(0);
  } finally { await close(); }
});

test('Com o emulador ligado, Android aparece sem poder marcar e diz quando fica disponível', async () => {
  const { page, close } = await launch(answering({ ...nothing, androidEmulator: { bytes: 6.2 * GB, freed: 0, blocked: 'in-use' }, androidSdk: { bytes: 3 * GB, freed: 0, blocked: 'in-use' } }));
  try {
    await page.locator('summary', { hasText: 'Liberar espaço' }).click();
    const row = page.getByRole('list', { name: 'O que o Runner ocupa' }).getByRole('listitem').filter({ hasText: 'Android' });
    await expect(row).toContainText('9,2 GB');
    await expect(row).toContainText('Fica disponível quando o emulador desligar.');
    await expect(page.getByRole('checkbox', { name: 'Android' })).toBeDisabled();
  } finally { await close(); }
});

test('Instalação em andamento segura as ferramentas e a tela diz isso, não que há uma sessão', async () => {
  const held = { ...usage, androidSdk: { bytes: 6.2 * GB, freed: 0, blocked: 'live-session' } };
  const core = answering(held).replace("failed: [], kept:", "failed: [], installing: true, kept:");
  const { page, close } = await launch(core);
  try {
    await page.locator('summary', { hasText: 'Liberar espaço' }).click();
    await expect(page.getByTestId('free-space-blockers')).toContainText('Há uma instalação em andamento.');
    await expect(page.getByTestId('free-space-blockers')).not.toContainText('sessão em andamento');
  } finally { await close(); }
});
