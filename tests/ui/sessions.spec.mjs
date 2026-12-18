import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from './renderer.mjs';

const MOB = '11111111-1111-4111-8111-111111111111';
const FED = '22222222-2222-4222-8222-222222222222';

// Arquivo fake criado apenas no diretório temporário do teste: nenhum core real é alterado.
const fakeCore = [
  'import { appendFileSync, mkdirSync, readFileSync, watchFile } from "node:fs";',
  'const saved = new Map();',
  'const fixture = () => JSON.parse(readFileSync(process.env.MR_TEST_FIXTURE, "utf8"));',
  // The real core tells the window when a session wrote logs; here a change of the fixture is that write.
  'watchFile(process.env.MR_TEST_FIXTURE, { interval: 100 }, () => { for (const session of fixture().sessions ?? []) process.parentPort.postMessage({ event: "logs.appended", payload: { sessionId: session.id } }); });',
  'const stopped = new Set();',
  'const removed = new Set();',
  'process.parentPort.on("message", ({ data: { id, channel, payload } }) => {',
  '  try {',
  '    const data = fixture();',
  '    let result;',
  '    if (channel === "catalog.list") result = [];',
  '    else if (channel === "settings.get") result = {};',
  '    else if (channel === "session.list") {',
  '      if (data.failList) throw new Error("LIST_UNAVAILABLE");',
  '      result = data.sessions.filter(item => !removed.has(item.id)).map(item => stopped.has(item.id) ? { ...item, state: "STOPPED" } : item);',
  '    } else if (channel === "session.remove") {',
  '      const kept = payload.sessionIds.filter(item => Object.hasOwn(data.keepOnRemove ?? {}, item) || (data.keepOnRemove ?? []).includes?.(item));',
  '      for (const item of payload.sessionIds) if (!kept.includes(item)) removed.add(item);',
  '      result = { removed: payload.sessionIds.filter(item => !kept.includes(item)), kept: kept.map(item => ({ id: item, reason: data.keepOnRemove?.[item] ?? "UNCERTAIN" })) };',
  '    } else if (channel === "session.verify") {',
  '      appendFileSync(process.env.MR_TEST_FIXTURE + ".verified", payload.sessionId + "\\n");',
  '      stopped.add(payload.sessionId);',
  '      result = { id: payload.sessionId, state: "STOPPED", uncertain: false };',
  '    } else if (channel === "session.stop") {',
  '      if (data.failStop) throw new Error("STOP_UNAVAILABLE");',
  '      const session = data.sessions.find(item => item.id === payload.sessionId);',
  '      if (!session) throw new Error("SESSION_NOT_FOUND");',
  '      stopped.add(session.id);',
  '      result = { ...session, state: "STOPPED" };',
  '      if (data.stopDelay) { setTimeout(() => { process.parentPort.postMessage({ id, ok: true, result }); process.parentPort.postMessage({ event: "session.updated", payload: result }); }, data.stopDelay); return; }',
  '      process.parentPort.postMessage({ event: "session.updated", payload: result });',
  '    } else if (channel === "artifact.reveal") {',
  '      throw new Error("ARTIFACT_NOT_FOUND");',
  '    } else if (channel === "logs.query") {',
  '      if (data.failLogs) throw new Error("LOGS_UNAVAILABLE");',
  '      appendFileSync(process.env.MR_TEST_FIXTURE + ".queries", JSON.stringify(payload) + "\\n");',
  '      const stored = (data.logs[payload.sessionId] ?? []).map((item, index) => ({ id: String(index).padStart(9, "0") + "-0", ...item }));',
  '      const matches = stored.filter(item => (!payload.channel || item.channel === payload.channel) &&',
  '        (!payload.severity || item.severity === payload.severity) && (!payload.since || (payload.since.includes("T") ? item.ts >= payload.since : item.id > payload.since)));',
  '      result = payload.since ? matches.slice(0, payload.limit) : matches.slice(-payload.limit);',
  '    } else if (channel === "device.operate") {',
  '      appendFileSync(process.env.MR_TEST_FIXTURE + ".operated", JSON.stringify(payload) + "\\n");',
  '      result = { ok: true };',
  '    } else if (channel === "recording.append") {',
  '      mkdirSync(process.env.MR_DATA_DIR + "/recordings", { recursive: true });',
  '      if (!saved.has(payload.id)) saved.set(payload.id, process.env.MR_DATA_DIR + "/recordings/" + payload.name.replace(/[^\\w.-]+/g, "-") + "-" + saved.size + "." + payload.extension);',
  '      appendFileSync(saved.get(payload.id), payload.bytes);',
  '    } else if (channel === "recording.save") {',
  '      result = { file: saved.get(payload.id) };',
  '    } else if (channel === "session.request") {',
  '      result = (data.requests ?? {})[payload.id] ?? null;',
  '    } else throw new Error("COMMAND_INVALID");',
  '    process.parentPort.postMessage({ id, ok: true, result });',
  '  } catch (error) {',
  '    process.parentPort.postMessage({ id, ok: false, error: { code: error.message } });',
  '  }',
  '});',
].join('\n');

function log(sessionId, message, channel = 'runner', severity = 'info') {
  return { sessionId, ts: '2026-10-31T20:00:00.000Z', channel, severity, message };
}

function fixture() {
  return {
    sessions: [
      { id: MOB, repositoryId: 'photo.gallery', state: 'RUNNING', appStatus: 'OPEN', stage: 'dsv', platform: 'ios', createdAt: '2026-10-31T21:00:00Z' },
      { id: FED, repositoryId: 'travel.planner', state: 'RUNNING', stage: 'dsv', platform: 'web', createdAt: '2026-10-31T20:00:00Z' },
    ],
    logs: {
      [MOB]: [log(MOB, 'Inicial do MOB'), log(MOB, 'Falha [redigido]', 'build', 'error')],
      [FED]: [log(FED, 'FED pronto')],
    },
  };
}

// What "Salvar logs" wrote: the one file in recordings with this name part.
const savedLogs = async (dataDir, part = '-logs-') => {
  const names = await readdir(path.join(dataDir, 'recordings')).catch(() => []);
  const name = names.find(item => item.includes(part));
  return name ? readFile(path.join(dataDir, 'recordings', name), 'utf8') : '';
};

test('parada que falhou mostra Tentar parar de novo, o aviso some quando o estado muda e a sessão conclui como Parada', async () => {
  const data = fixture();
  data.sessions[0].state = 'APP_READY';
  data.sessions[1].state = 'STOP_FAILED';
  data.sessions[1].reason = 'PROCESS_STOP_FAILED';
  data.failStop = true;
  const runner = await start(data);
  try {
    const { page } = runner;
    await expect(page.getByTestId('session-space')).toContainText('Tela carregada');
    await showAll(page);
    const fed = page.getByTestId('session-card').filter({ hasText: 'Navegador' });
    await expect(fed.getByTestId('session-status')).toContainText('Não parou');
    await fed.locator('.session-row').click();
    await expect(page.getByRole('alert')).toContainText('Não foi possível encerrar todos os processos da sessão');
    const retry = page.getByRole('button', { name: /^Tentar parar de novo Projeto, dsv, Navegador, iniciada / });
    await expect(retry).toBeEnabled();
    await retry.click();
    await expect(page.getByRole('alert')).toHaveCount(2);
    data.failStop = false;
    await runner.update();
    await retry.click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Tentar parar de novo/ })).toHaveCount(0);
    await showAll(page);
    await expect(fed.getByTestId('session-status')).toContainText('Parada');
  } finally { await runner.close(); }
});

test('página do app parada: o aviso e as duas saídas valem na janela com as mesmas ops do agente', async () => {
  const data = fixture();
  data.sessions[0].appStatus = 'PAGE_STOPPED';
  const runner = await start(data);
  try {
    const { page } = runner;
    const notice = page.getByTestId('page-stopped');
    await expect(notice).toContainText('A página do app parou');
    await expect(picker(page).locator('option').first()).toHaveText(/A página do app parou/);
    await notice.getByRole('button', { name: 'Recarregar o app' }).click();
    await notice.getByRole('button', { name: 'Abrir de novo' }).click();
    await expect.poll(async () => (await readFile(`${runner.fixturePath}.operated`, 'utf8').catch(() => '')).trim().split('\n').length).toBe(2);
    const calls = (await readFile(`${runner.fixturePath}.operated`, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
    expect(calls.map(call => [call.kind, call.op])).toEqual([['app', 'relaunch'], ['app', 'launch']]);
  } finally { await runner.close(); }
});

test('várias paradas ao mesmo tempo: cada sessão tem a sua e nenhuma bloqueia a outra', async () => {
  const data = fixture();
  data.stopDelay = 1500;
  const runner = await start(data);
  try {
    const { page } = runner;
    const stopOne = async name => {
      await page.getByRole('button', { name: new RegExp(`^Parar ${name}`) }).click();
    };
    await stopOne('Projeto');
    await expect(page.getByRole('button', { name: /^Parar / })).toBeDisabled();
    await picker(page).selectOption({ index: 1 });
    await expect(page.getByRole('button', { name: /^Parar / })).toBeEnabled();
    await stopOne('Projeto');
    await showAll(page);
    await expect(page.getByTestId('session-status').filter({ hasText: 'Parada' })).toHaveCount(2, { timeout: 8000 });
  } finally { await runner.close(); }
});

test('aviso de erro ao parar some ao sair da tela de Sessões', async () => {
  const data = fixture();
  data.failStop = true;
  const runner = await start(data);
  try {
    const { page } = runner;
    await page.getByRole('button', { name: /^Parar / }).first().click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('alert')).toBeVisible();
    await page.getByRole('button', { name: /^Ajustes/ }).click();
    await page.getByRole('button', { name: 'Sessões', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
  } finally { await runner.close(); }
});

/** Com uma sessão aberta a lista fica escondida: o seletor da barra troca de sessão ou traz a lista inteira. */
const picker = page => page.getByLabel('Sessão', { exact: true });
const showAll = page => picker(page).selectOption({ label: 'Todas as sessões' });

async function start(data) {
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-sessions-')));
  const corePath = path.join(dataDir, 'fake-core.mjs');
  const fixturePath = path.join(dataDir, 'fixture.json');
  await writeFile(corePath, fakeCore);
  await writeFile(fixturePath, JSON.stringify(data));
  const server = await createServer({ configFile: path.resolve('vite.config.mjs'), server: { port: 0 } });
  let app;
  try {
    await server.listen();
    app = await electron.launch({
      args: ['.'],
      env: {
        ...process.env, MR_DATA_DIR: dataDir, MR_CORE_ENTRY: corePath,
        MR_TEST_FIXTURE: fixturePath, VITE_DEV_SERVER_URL: server.resolvedUrls.local[0],
      },
    });
    const page = await app.firstWindow();
    await page.getByRole('button', { name: 'Sessões', exact: true }).click();
    return {
      page,
      app,
      dataDir,
      fixturePath,
      update: async () => writeFile(fixturePath, JSON.stringify(data)),
      close: async () => { await app.close(); await server.close(); await rm(dataDir, { recursive: true, force: true }); },
    };
  } catch (error) {
    await app?.close();
    await server.close();
    await rm(dataDir, { recursive: true, force: true });
    throw error;
  }
}

test('sessões independentes, logs filtrados, pausa, exportação e recuperação de falhas', async () => {
  test.setTimeout(90000);
  const data = fixture();
  const runner = await start(data);
  const { page } = runner;
  await page.setViewportSize({ width: 1700, height: 900 });
  try {
    await expect(page.getByRole('heading', { name: 'Sessões', exact: true })).toBeVisible();
    await expect(picker(page).locator('option')).toHaveCount(3);
    await expect(picker(page).locator('option:checked')).toContainText('Em execução');
    await expect(page.getByTestId('log-view')).toContainText('Inicial do MOB');

    const view = page.getByTestId('log-view');
    await expect(page.getByRole('button', { name: 'Limpar filtros' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Erros 1', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await page.getByRole('button', { name: 'Erros 1', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Erros 1', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(view).toContainText('Falha [redigido]');
    await expect(view).not.toContainText('Inicial do MOB');
    await page.getByRole('button', { name: 'Limpar filtros' }).click();
    await expect(page.getByRole('button', { name: 'Limpar filtros' })).toHaveCount(0);
    await expect(view).toContainText('Inicial do MOB');
    await page.getByRole('button', { name: 'Build 1', exact: true }).click();
    await expect(view).not.toContainText('Inicial do MOB');
    await expect(view).toContainText('Falha [redigido]');
    await page.getByRole('button', { name: 'Limpar filtros' }).click();

    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true, value: { writeText: async value => { window.__copiedLog = value; } },
      });
    });
    await page.getByTestId('log-view').getByRole('button').first().click();
    await page.getByRole('button', { name: 'Copiar mensagem', exact: true }).click();
    expect(await page.evaluate(() => window.__copiedLog)).toContain('Inicial do MOB');

    await expect(page.getByRole('button', { name: /Pausar|Retomar/ })).toHaveCount(0);
    await page.keyboard.press('Escape'); await page.mouse.move(0, 0);
    data.logs[MOB].push(log(MOB, 'Nova mensagem'));
    await runner.update();
    await expect(page.getByTestId('log-view')).toContainText('Nova mensagem', { timeout: 9000 });
    const queries = (await readFile(runner.fixturePath + '.queries', 'utf8')).trim().split('\n').map(line => JSON.parse(line)).filter(query => query.sessionId === MOB && !query.channel);
    expect(queries[0].since).toBeUndefined();
    expect(queries.some(query => query.since === '000000001-0')).toBe(true);
    expect(queries.filter(query => !query.since)).toHaveLength(1);
    await expect(page.getByTestId('log-view')).toContainText('Inicial do MOB');

    await page.getByRole('button', { name: 'Salvar logs' }).click();
    await expect(page.getByTestId('saved-notice')).toContainText('Salvo em');
    await expect(page.getByTestId('saved-notice').getByRole('button', { name: 'Mostrar na pasta' })).toBeVisible();
    const content = await savedLogs(runner.dataDir);
    expect(content).toContain('Falha [redigido]');

    await picker(page).selectOption(FED);
    await expect(page.getByTestId('log-view')).toContainText('FED pronto');
    await expect(page.getByTestId('log-view')).not.toContainText('Inicial do MOB');

    data.failStop = true;
    await runner.update();
    await picker(page).selectOption(MOB);
    await page.getByRole('button', { name: /^Parar Projeto, dsv, iPhone, iniciada / }).click();
    await expect(page.getByRole('alert')).toContainText('Não foi possível concluir a operação.');
    data.failStop = false;
    await runner.update();
    await page.getByRole('button', { name: /^Parar Projeto, dsv, iPhone, iniciada / }).click();
    await expect(picker(page).locator('option:checked')).toContainText('Parada');
    await expect(picker(page).locator('option').filter({ hasText: 'Navegador' })).toContainText('Em execução');

    data.failList = true;
    await runner.update();
    await page.reload();
    await page.getByRole('button', { name: 'Sessões', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Sem resposta do Runner' })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    data.failList = false;
    await runner.update();
    await page.getByRole('button', { name: 'Tentar de novo' }).click();
    await expect(page.getByText('Sem resposta do Runner')).toHaveCount(0);

    await page.addScriptTag({ path: path.resolve('node_modules/axe-core/axe.min.js') });
    const violations = await page.evaluate(async () => {
      const results = await window.axe.run(document.querySelector('section[aria-labelledby="sessions-title"]'));
      return results.violations.map(item => ({ id: item.id, targets: item.nodes.map(node => node.target) }));
    });
    expect(violations).toEqual([]);
  } finally { await runner.close(); }
});

test('limite IPC de 1000 logs, virtualização e erro recuperável da consulta', async () => {
  const data = fixture();
  data.logs[MOB] = Array.from({ length: 1205 }, (_, index) => log(MOB, 'Evento ' + String(index).padStart(4, '0')));
  const runner = await start(data);
  const { page } = runner;
  try {
    // The view follows the newest event, like a terminal.
    await expect(page.getByTestId('log-view')).toContainText('Evento 1204');
    await expect(page.getByText('Mostrando as últimas')).toHaveCount(0);
    await page.getByRole('button', { name: 'Salvar logs' }).click();
    await expect.poll(() => savedLogs(runner.dataDir), { timeout: 8000 }).toContain('Evento 1204');
    const whole = await savedLogs(runner.dataDir);
    expect(whole).toContain('Evento 0000');
    expect(whole.match(/Evento \d{4}/g)).toHaveLength(1205);
    const visibleRows = await page.getByTestId('log-view').locator('[data-index]').count();
    expect(visibleRows).toBeGreaterThan(0);
    expect(visibleRows).toBeLessThan(60);
    await expect(page.getByTestId('log-view')).not.toContainText('Evento 0000');
    await page.getByTestId('log-view').focus();
    await page.keyboard.press('Home');
    await expect(page.getByTestId('log-view')).toContainText('Evento 0205');
    await expect(page.getByTestId('log-follow')).toBeVisible();
    await page.keyboard.press('End');
    await expect(page.getByTestId('log-view')).toContainText('Evento 1204');
    await expect(page.getByTestId('log-follow')).toHaveCount(0);

    data.failLogs = true;
    await runner.update();
    await page.waitForTimeout(2500);
    await expect(page.getByText('Sem resposta do Runner')).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: 'Sem resposta do Runner' })).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('Sem resposta do Runner')).toHaveCount(1);
    await expect(page.getByRole('alert')).toHaveCount(0);
    data.failLogs = false;
    await runner.update();
    await expect(page.getByText('Sem resposta do Runner')).toHaveCount(0, { timeout: 6000 });
    await expect(page.getByTestId('log-view')).toContainText('Evento 1204');
  } finally { await runner.close(); }
});

test('o andamento de uma sessão que está iniciando avisa com calma quando a leitura falha e some quando ela volta', async () => {
  test.setTimeout(60000);
  const data = fixture();
  data.sessions[0].state = 'STARTING';
  data.failLogs = true;
  const runner = await start(data);
  const { page } = runner;
  try {
    const steps = page.getByRole('list', { name: 'Etapas da sessão' });
    await expect(steps).toBeVisible();
    const stalled = page.getByRole('status').filter({ hasText: 'Sem resposta do Runner' });
    await expect(stalled).toHaveCount(1, { timeout: 15000 });
    await expect(page.getByRole('alert')).toHaveCount(0);
    data.failLogs = false;
    await runner.update();
    await expect(stalled).toHaveCount(0, { timeout: 8000 });
  } finally { await runner.close(); }
});

test('as etapas de uma sessão que está iniciando dizem Dependências, o que ela faz agora e há quanto tempo', async () => {
  const data = fixture();
  data.sessions[0].state = 'STARTING';
  data.sessions[0].createdAt = new Date(Date.now() - 65000).toISOString();
  data.logs[MOB] = [{ ...log(MOB, 'Instalando as dependências do projeto'), code: 'PHASE_DEPENDENCIES' }];
  const runner = await start(data);
  const { page } = runner;
  try {
    const steps = page.getByRole('list', { name: 'Etapas da sessão' });
    await expect(steps.getByRole('listitem')).toHaveText(['Copiar código', 'Dependências', 'Preparar', 'Iniciar']);
    await expect(steps.getByRole('listitem').nth(1)).toHaveAttribute('aria-current', 'step');
    await expect(page.getByTestId('phase-progress')).toHaveText(/^Instalando as dependências do projeto · em andamento há \d+ (s|min)$/);
  } finally { await runner.close(); }
});

test('logs repetidos viram uma linha, detalhe abre ao clicar e a origem só lista o que existe', async () => {
  const data = fixture();
  data.logs[MOB] = [
    ...Array.from({ length: 3 }, () => log(MOB, 'Porta em uso', 'runner', 'error')),
    log(MOB, 'npm aviso', 'build', 'warn'), log(MOB, 'Servidor ouvindo'),
  ];
  data.logs[MOB][0].code = 'PORT_IN_USE';
  data.logs[MOB][1].code = 'PORT_IN_USE';
  data.logs[MOB][2].code = 'PORT_IN_USE';
  const runner = await start(data);
  const { page } = runner;
  try {
    const view = page.getByTestId('log-view');
    await expect(view.locator('[data-index]')).toHaveCount(3);
    await expect(view).toContainText('Porta em uso');
    await expect(view.locator('.log-count')).toHaveText('×3');
    await expect(view).not.toContainText('PORT_IN_USE');
    await view.getByRole('button', { name: /Porta em uso/ }).click();
    await expect(view).not.toContainText('PORT_IN_USE');
    await expect(page.locator('.log-flyout .log-field', { hasText: 'Código' })).toContainText('PORT_IN_USE');
    await expect(page.locator('.log-flyout .log-occurrence')).toHaveCount(3);
    await page.getByRole('button', { name: 'Erros 3', exact: true }).click();
    await expect(view.locator('[data-index]')).toHaveCount(1);
    // Each count follows the other filter: only the 3 runner errors remain visible.
    await expect(page.getByRole('button', { name: 'Runner 3', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Limpar filtros' }).click();
    await page.getByRole('button', { name: 'Build 1', exact: true }).click();
    await expect(view).toContainText('npm aviso');
    await expect(view).not.toContainText('Servidor ouvindo');
  } finally { await runner.close(); }
});

test('a saída de um script do projeto chega como um bloco só: título na linha, todas as linhas em ordem ao abrir, origem do passo e contagem', async () => {
  const data = fixture();
  const lines = ['Configuração incompleta', '  - CHAVE_UM', '  - CHAVE_DOIS', 'Revise o arquivo de ambiente'];
  data.logs[MOB] = [{ ...log(MOB, lines.join('\n'), 'build', 'warn'), code: 'STEP_DIAGNOSTIC', lines, count: 2, source: 'Passo 1 de 2: npm run preparar' }];
  const runner = await start(data);
  const { page } = runner;
  await page.setViewportSize({ width: 1700, height: 900 });
  try {
    const view = page.getByTestId('log-view');
    await expect(view.locator('[data-index]')).toHaveCount(1);
    await expect(view).toContainText('Configuração incompleta');
    await expect(view).toContainText('+3 linhas');
    await expect(view.locator('.log-count')).toHaveText('×2');
    await view.getByRole('button', { name: /Configuração incompleta/ }).click();
    await expect(page.locator('.log-flyout')).toContainText('Passo 1 de 2: npm run preparar');
    await expect(page.locator('.log-flyout .log-full')).toHaveText(lines.join('\n'));
  } finally { await runner.close(); }
});

test('só linhas consecutivas idênticas se juntam; abrir mostra cada ocorrência com a hora; Rede nunca junta; busca acha e Salvar logs escreve todas', async () => {
  test.setTimeout(60000);
  const data = fixture();
  const at = (second, message, channel = 'console', severity = 'info') => ({ ...log(MOB, message, channel, severity), ts: `2026-10-31T20:00:0${second}.000Z` });
  data.logs[MOB] = [at(1, 'Salvou o pedido'), at(2, 'Salvou o pedido'), at(3, 'Outra coisa'), at(4, 'Salvou o pedido'),
    at(5, 'GET 200 /ping · 5 ms', 'http'), at(6, 'GET 200 /ping · 5 ms', 'http')].map((item, index) => item.channel === 'http' ? { ...item, id: `00000000${index}-0` } : item);
  const runner = await start(data);
  const { page } = runner;
  await page.setViewportSize({ width: 1700, height: 900 });
  try {
    const view = page.getByTestId('log-view');
    await expect(view.locator('.log-line')).toHaveCount(5);
    await expect(view.locator('.log-count')).toHaveText('×2');
    await expect(view.locator('.log-line').filter({ hasText: '/ping' })).toHaveCount(2);
    await expect(view.locator('.log-line').filter({ hasText: '×' })).toHaveCount(1);
    await view.locator('.log-line').first().click();
    const occurrences = page.locator('.log-flyout .log-occurrence');
    await expect(occurrences).toHaveCount(2);
    const times = await occurrences.locator('time').allTextContents();
    expect(new Set(times).size).toBe(2);
    await page.getByRole('searchbox', { name: 'Buscar nos logs' }).fill('salvou');
    await expect(view.locator('mark').first()).toHaveText('Salvou');
    await expect(view.locator('.log-line')).toHaveCount(2);
    await expect(page.locator('.log-flyout .log-occurrence mark')).toHaveCount(2);
    await page.getByRole('button', { name: 'Limpar filtros' }).click();
    await expect(page.getByRole('searchbox', { name: 'Buscar nos logs' })).toHaveValue('');
    await page.getByRole('button', { name: 'Salvar logs' }).click();
    await expect.poll(() => savedLogs(runner.dataDir)).toContain('Outra coisa');
    const saved = await savedLogs(runner.dataDir);
    expect(saved.split('Salvou o pedido').length - 1).toBe(3);
    expect(saved.split('GET 200 /ping').length - 1).toBe(2);
  } finally { await runner.close(); }
});

test('Build e Runner se organizam por etapa: a que falhou vem aberta, a concluída fechada com a duração', async () => {
  test.setTimeout(60000);
  const data = fixture();
  const at = (second, message, code, channel = 'runner', severity = 'info') => ({ ...log(MOB, message, channel, severity), ts: `2026-10-31T20:00:0${second}.000Z`, code });
  data.logs[MOB] = [at(1, 'Copiando a versão do código main para uma pasta isolada.', 'PHASE_STAGE_SOURCE'), at(2, 'Pasta pronta', undefined, 'build'),
    at(2, 'Copiando a versão do código main levou 0.9 s.', 'PHASE_TIMING'), at(3, 'Compilando android.', 'PHASE_BUILD'),
    at(4, 'Falha ao compilar o módulo', undefined, 'build', 'error'), at(5, 'Servidor ouvindo', undefined, 'console')];
  const runner = await start(data);
  const { page } = runner;
  try {
    const view = page.getByTestId('log-view');
    const done = view.getByRole('button', { name: /Copiar o código/ });
    const failed = view.getByRole('button', { name: /Gerar o app/ });
    await expect(done).toHaveAttribute('aria-expanded', 'false');
    await expect(done).toContainText('0,9 s');
    await expect(failed).toHaveAttribute('aria-expanded', 'true');
    await expect(view).toContainText('Falha ao compilar o módulo');
    await expect(view).not.toContainText('Pasta pronta');
    await expect(view).not.toContainText('levou 0.9 s');
    await expect(view).toContainText('Servidor ouvindo');
    await done.click();
    await expect(view).toContainText('Pasta pronta');
  } finally { await runner.close(); }
});

test('app com espaço no nome (Minha Loja.app) não derruba a lista de sessões', async () => {
  const data = fixture();
  data.sessions[0].artifact = { name: 'Minha Loja.app', kind: 'app', sha256: 'a'.repeat(64), bytes: 1024, appId: 'example.app', signature: 'SIGNED' };
  const runner = await start(data);
  try {
    await expect(runner.page.getByText('Não foi possível concluir a operação.')).toHaveCount(0);
    await expect(runner.page.getByLabel('Sessão', { exact: true })).toBeVisible();
  } finally { await runner.close(); }
});

test('artefato indisponível informa erro e libera nova tentativa', async () => {
  const data = fixture();
  data.sessions[0].artifact = { name: 'app-debug.apk', kind: 'apk', sha256: 'a'.repeat(64), bytes: 1024,
    appId: 'example.app', signature: 'SIGNED' };
  const runner = await start(data);
  try {
    await runner.page.getByLabel('Mais ações', { exact: true }).click();
    await runner.page.getByRole('menuitem', { name: 'Mostrar o app na pasta' }).click();
    await expect(runner.page.getByRole('alert')).toContainText('O app gerado não foi encontrado. Gere o app de novo e confira a etapa de build nos logs.');
    await runner.page.getByLabel('Mais ações', { exact: true }).click();
    await expect(runner.page.getByRole('menuitem', { name: 'Mostrar o app na pasta' })).toBeEnabled();
  } finally { await runner.close(); }
});

test('linha de Rede abre o detalhe completo, sem máscara; corpo grande abre rápido e binário só mostra tipo e tamanho', async () => {
  test.setTimeout(90000);
  const data = fixture();
  const big = JSON.stringify({ items: Array.from({ length: 115000 }, (_, index) => ({ id: index, nome: `item ${index}`, ativo: index % 2 === 0 })) }, null, 2);
  data.logs[MOB] = [
    { ...log(MOB, 'GET 200 /api/itens · 120 ms', 'http', 'info'), id: '000000001-0' },
    { ...log(MOB, 'GET 200 /logo.png · 8 ms', 'http', 'info'), id: '000000002-0' },
    { ...log(MOB, 'GET 200 /favicon.ico · 9 ms', 'http', 'info'), id: '000000003-0' },
  ];
  data.requests = {
    '000000001-0': { method: 'GET', url: 'https://api.exemplo.com/api/itens?token=SEGREDO', status: 200, durationMs: 120,
      requestHeaders: { Authorization: 'Bearer SEGREDO', Cookie: 'sid=1' }, responseHeaders: { 'content-type': 'application/json' },
      request: { kind: 'empty', size: 0 }, response: { kind: 'json', size: big.length, contentType: 'application/json', text: big } },
    '000000002-0': { method: 'GET', url: 'https://api.exemplo.com/logo.png', status: 200, durationMs: 8, requestHeaders: {}, responseHeaders: { 'content-type': 'image/png' },
      request: { kind: 'empty', size: 0 }, response: { kind: 'binary', size: 2048, contentType: 'image/png' } },
    '000000003-0': { method: 'GET', url: 'https://app/favicon.ico', status: 200, durationMs: 9, requestHeaders: {}, responseHeaders: { 'content-type': 'image/x-icon' },
      request: { kind: 'empty', size: 0 }, response: { kind: 'unavailable', size: 0, announced: 306419, contentType: 'image/x-icon' } },
  };
  const runner = await start(data);
  const { page } = runner;
  try {
    const view = page.getByTestId('log-view');
    await view.getByRole('button', { name: /GET \/api\/itens/ }).click();
    await expect(page.getByTestId('request-body')).toContainText('"items"');
    await expect(page.getByTestId('request-detail')).toContainText('https://api.exemplo.com/api/itens?token=SEGREDO');
    await page.getByText('Cabeçalhos da requisição').click();
    await expect(page.getByTestId('request-detail')).toContainText('Authorization');
    await expect(page.getByTestId('request-detail')).toContainText('Bearer SEGREDO');
    expect(await page.getByTestId('request-body').locator('.request-line').count()).toBeLessThan(200);
    await view.getByRole('button', { name: /GET \/logo\.png/ }).click();
    await expect(page.getByText('image/png · 2.0 KB')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Salvar arquivo' })).toBeVisible();
    await view.getByRole('button', { name: /GET \/favicon\.ico/ }).click();
    await expect(page.getByText(/Conteúdo não disponível: o aparelho informou 299\.2 KB/)).toBeVisible();
  } finally { await runner.close(); }
});

test('Salvar logs abre com os dados da sessão e leva cada requisição completa, sem tela de suporte à parte', async () => {
  test.setTimeout(60000);
  const data = fixture();
  const lines = [['GET 200 /ok · 5 ms', 200], ['GET 500 /e1 · 5 ms', 500], ['GET 404 /e2 · 5 ms', 404], ['GET falhou /e3 · 5 ms', 0], ['GET 503 /e4 · 5 ms', 503],
    ['POST 400 /e5 · 5 ms', 400], ['GET 502 /e6 · 5 ms', 502], ['GET 200 /ok2 · 5 ms', 200]];
  data.logs[MOB] = lines.map(([message], index) => ({ ...log(MOB, message, 'http', index === 0 || index === 7 ? 'info' : 'error'), id: `00000000${index}-0` }));
  data.requests = Object.fromEntries(lines.map(([message, status], index) => [`00000000${index}-0`, {
    method: message.split(' ')[0], url: `https://api.exemplo.com/${message.split(' ')[2]}?token=SEGREDO`, status: status || undefined, failed: status === 0, durationMs: 5,
    requestHeaders: { Authorization: 'Bearer SEGREDO' }, responseHeaders: {}, request: { kind: 'empty', size: 0 },
    response: { kind: 'text', size: 7, contentType: 'text/plain', text: `corpo-${index}` } }]));
  Object.assign(data.sessions[0], { device: 'iPhone 15', deviceOs: 'iOS 17.4', variant: 'hml', appVersion: '1.4.2', sourceMode: 'ref', ref: 'feat/login' });
  const runner = await start(data);
  const { page } = runner;
  try {
    await expect(page.getByText('Detalhes para o suporte')).toHaveCount(0);
    await expect(page.locator('.log-line')).toHaveCount(8);
    await page.getByRole('button', { name: 'Salvar logs' }).click();
    await expect.poll(() => savedLogs(runner.dataDir)).toContain('Identificador da sessão: ' + MOB);
    const saved = await savedLogs(runner.dataDir);
    expect(saved.startsWith('Projeto: ')).toBe(true);
    for (const line of ['Variante: hml', 'Aparelho: iPhone 15 · iOS 17.4', 'Tipo: Testar uma branch', 'Versão do app: 1.4.2', 'Branch pedida: feat/login', 'Início: ']) expect(saved).toContain(line);
    expect(saved).toContain('POST 400 /e5');
    expect(saved).toContain('https://api.exemplo.com//e6?token=SEGREDO');
    expect(saved).toContain('Authorization: Bearer SEGREDO');
    expect(saved).toContain('corpo-6');
  } finally { await runner.close(); }
});

test('Sessões anteriores: excluir uma, várias ou todas, com confirmação; a que pode ter processo vivo fica e é explicada', async () => {
  const data = fixture();
  const ended = ['33333333-3333-4333-8333-333333333333', '44444444-4444-4444-8444-444444444444', '55555555-5555-4555-8555-555555555555'];
  data.sessions.push(...ended.map((id, index) => ({ id, repositoryId: `ended.app${index}`, state: index === 2 ? 'FAILED' : 'STOPPED', stage: 'dsv', platform: 'web', createdAt: `2026-10-30T1${index}:00:00Z` })));
  data.keepOnRemove = { [ended[2]]: 'UNCERTAIN' };
  const runner = await start(data);
  try {
    const { page } = runner;
    await showAll(page);
    const history = page.getByRole('region', { name: 'Sessões anteriores' });
    await expect(history.getByTestId('session-card')).toHaveCount(3);
    await expect(page.getByRole('button', { name: /^Excluir/ })).toHaveCount(0);
    await history.getByRole('checkbox').last().check();
    await page.getByRole('button', { name: 'Excluir (1)' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click();
    await expect(history.getByTestId('session-card')).toHaveCount(3);
    await page.getByRole('button', { name: 'Excluir (1)' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Excluir' }).click();
    await expect(history.getByTestId('session-card')).toHaveCount(2);
    await page.getByLabel('Selecionar todas').check();
    await page.getByRole('button', { name: 'Excluir (2)' }).click();
    await expect(page.getByRole('dialog')).toContainText('Excluir 2 sessões?');
    await page.getByRole('dialog').getByRole('button', { name: 'Excluir' }).click();
    await expect(history.getByTestId('session-card')).toHaveCount(1);
    await expect(page.getByTestId('remove-uncertain')).toContainText('O Runner não conseguiu confirmar que 1 sessão parou');
    await expect(page.getByLabel('Selecionar todas')).not.toBeChecked();
    await page.getByRole('button', { name: 'Verificar de novo' }).click();
    await expect(page.getByTestId('remove-uncertain')).toHaveCount(0);
    await expect.poll(() => readFile(runner.fixturePath + '.verified', 'utf8')).toContain(ended[2]);
  } finally { await runner.close(); }
});

const webpackWarning = [`Module not found: Error: Can't resolve 'stream' in '/workspace/app/node_modules/@exemplo/biblioteca-de-dados/dist/esm/internal/transport/readable'`, '',
  'BREAKING CHANGE: webpack < 5 used to include polyfills for node.js core modules by default.', 'This is no longer the case. Verify if you need this module and configure a polyfill for it.', '',
  'If you want to include a polyfill, you need to:', `\t- add a fallback 'resolve.fallback: { "stream": require.resolve("stream-browserify") }'`, `\t- install 'stream-browserify'`,
  "If you don't want to include a polyfill, you can use an empty module like this:", '\tresolve.fallback: { "stream": false }'].join('\n');
const angularError = ['\u001b[31mError\u001b[39m: src/app/pedidos/pedido.component.ts:42:18 - \u001b[91merror\u001b[39m\u001b[90m TS2339: \u001b[39mProperty \'nome\' does not exist on type \'Pedido\'.', '',
  '\u001b[7m42\u001b[0m     return this.pedido.nome;', '\u001b[7m  \u001b[0m \u001b[91m                     ~~~~\u001b[0m'].join('\n');
const bigObject = { $o: '', p: [['pedido', { $o: '', p: [['id', 1042], ['itens', { $a: 'Array', n: 2, p: [{ $o: '', p: [['sku', 'A-1'], ['qtd', 2], ['opcoes', { $o: '', p: [['cor', 'azul'], ['tamanho', 'M']] }]] }, { $o: '', p: [['sku', 'B-7'], ['qtd', 1]] }] }], ['cliente', { $o: '', p: [['nome', 'Ana'], ['endereco', { $o: '', p: [['cidade', 'Belo Horizonte'], ['uf', 'MG']] }]] }]] }], ['origem', 'carrinho']] };
const longToken = 'tok_' + 'a1B2'.repeat(500);
const longQuery = `/api/busca?q=${'termo-de-busca-'.repeat(40)}&ordem=desc`;

test('toda linha recolhida tem uma linha só e a mesma altura, com a coluna direita no mesmo lugar e sem rolagem horizontal; o conteúdo inteiro só aparece aberto', async () => {
  test.setTimeout(60000);
  const data = fixture();
  const at = (second, message, channel = 'console', severity = 'info', extra = {}) => ({ ...log(MOB, message, channel, severity), ts: `2026-10-31T20:00:0${second}.000Z`, ...extra });
  data.logs[MOB] = [at(1, 'Tela inicial carregada'), at(2, webpackWarning, 'build', 'warn'), at(3, angularError, 'build', 'error'),
    at(4, `Pedido: ${longToken}`, 'console', 'warn'), at(5, `GET 200 ${longQuery} · 12 ms`, 'http', 'info', { id: '000000001-0', detail: { method: 'GET', host: 'api.exemplo.com', status: 200, size: 1536 } }),
    at(6, 'Pedido carregado', 'console', 'info', { detail: { args: ['Pedido carregado', bigObject] } }), at(7, '    \t   com recuo e\ttabulação', 'console', 'info')];
  const runner = await start(data);
  const { page } = runner;
  try {
    const view = page.getByTestId('log-view');
    for (const width of [1280, 520]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(view.locator('.log-line')).toHaveCount(7);
      const geometry = await view.evaluate(node => ({ over: node.scrollWidth - node.clientWidth,
        heights: [...node.querySelectorAll('.log-line')].map(item => Math.round(item.getBoundingClientRect().height)),
        rights: [...node.querySelectorAll('.log-line')].map(item => Math.round([...item.children].filter(cell => cell.getClientRects().length).at(-1).getBoundingClientRect().right)),
        lefts: [...node.querySelectorAll('.log-line .log-message')].map(item => Math.round(item.getBoundingClientRect().left)) }));
      expect(geometry.over).toBeLessThanOrEqual(0);
      expect(new Set(geometry.heights).size).toBe(1);
      expect(new Set(geometry.rights).size).toBe(1);
      expect(new Set(geometry.lefts).size).toBe(1);
    }
    const request = view.locator('.log-line', { hasText: '/api/busca' });
    await expect(request.locator('.log-host')).toHaveText('api.exemplo.com');
    await expect(request.locator('.log-status')).toHaveText('200');
    await expect(request.locator('.col-ms')).toHaveText('12');
    await expect(request.locator('.col-size')).toHaveText('1,5 KB');
    await expect(view).toContainText("Module not found: Error: Can't resolve 'stream'");
    await expect(view).toContainText('+7 linhas');
    await expect(view).not.toContainText('BREAKING CHANGE');
    await expect(view).not.toContainText('[31m');
    await expect(view).toContainText('Error: src/app/pedidos/pedido.component.ts:42:18 - error TS2339');
    await expect(view.locator('.log-line').last().locator('.log-text')).toHaveText('com recuo e tabulação');
    await page.setViewportSize({ width: 1280, height: 800 });
    await view.locator('.log-line').nth(1).click();
    await expect(page.locator('.log-flyout .log-full')).toContainText('BREAKING CHANGE: webpack < 5');
    await expect(page.locator('.log-flyout .log-full')).toContainText('\t- install \'stream-browserify\'');
    expect(await view.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);
    await view.locator('.log-line').nth(1).click();
    await view.locator('.log-line').nth(3).click();
    await expect(page.locator('.log-flyout .log-full')).toContainText(longToken);
    expect(await view.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);
  } finally { await runner.close(); }
});

test('cada linha aberta tem o mesmo grupo de cópia; Rede copia URL, cURL completo, resposta e requisição; objeto do console copia como JSON', async () => {
  test.setTimeout(60000);
  const data = fixture();
  const at = (second, message, channel = 'console', severity = 'info', extra = {}) => ({ ...log(MOB, message, channel, severity), ts: `2026-10-31T20:00:0${second}.000Z`, ...extra });
  data.logs[MOB] = [at(1, 'Track Event', 'console', 'info', { detail: { args: ['Track Event', { $o: '', p: [['id', 7], ['tags', { $a: 'Array', n: 1, p: ['a'] }]] }] } }),
    at(2, 'POST 201 /api/pedidos · 30 ms', 'http', 'info', { id: '000000001-0' })];
  data.requests = { '000000001-0': { method: 'POST', url: 'https://api.exemplo.com/api/pedidos?x=1', status: 201, durationMs: 30,
    requestHeaders: { 'Content-Type': 'application/json', 'X-Nome': "d'Ávila" }, responseHeaders: {}, request: { kind: 'json', size: 12, contentType: 'application/json', text: '{"a":"it\'s"}' },
    response: { kind: 'json', size: 10, contentType: 'application/json', text: '{"ok":true}' } } };
  const runner = await start(data);
  const { page } = runner;
  await page.setViewportSize({ width: 1700, height: 900 });
  try {
    await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async value => { window.__copied = value; } } }); });
    const view = page.getByTestId('log-view');
    await view.locator('.log-line').first().click();
    await expect(page.locator('.log-flyout-foot').getByRole('button')).toHaveCount(2);
    await page.getByRole('button', { name: 'Copiar objeto' }).click();
    expect(JSON.parse(await page.evaluate(() => window.__copied))).toEqual(['Track Event', { id: 7, tags: ['a'] }]);
    await expect(page.getByRole('status').filter({ hasText: 'Copiado' })).toBeVisible();
    await view.locator('.log-line').nth(1).click();
    await expect(page.getByRole('button', { name: 'Copiar cURL' })).toBeEnabled();
    await expect(page.locator('.log-flyout-foot').getByRole('button')).toHaveCount(2);
    await page.getByRole('button', { name: 'Copiar cURL' }).click();
    const curl = await page.evaluate(() => window.__copied);
    expect(curl).toBe("curl 'https://api.exemplo.com/api/pedidos?x=1' \\\n  -H 'Content-Type: application/json' \\\n  -H 'X-Nome: d'\\''Ávila' \\\n  --data-raw '{\"a\":\"it'\\''s\"}'");
    const fromMenu = async name => { await page.locator('.log-flyout-foot [aria-haspopup="menu"]').click(); await page.getByRole('menuitem', { name, exact: true }).click(); return page.evaluate(() => window.__copied); };
    expect(await fromMenu('Copiar URL')).toBe('https://api.exemplo.com/api/pedidos?x=1');
    expect(await fromMenu('Copiar resposta')).toBe('{\n  "ok": true\n}');
    expect(await fromMenu('Copiar requisição')).toContain('X-Nome: d\'Ávila');
    expect(await fromMenu('Copiar como fetch')).toBe('fetch("https://api.exemplo.com/api/pedidos?x=1", {\n  "headers": {\n    "Content-Type": "application/json",\n    "X-Nome": "d\'Ávila"\n  },\n  "body": "{\\"a\\":\\"it\'s\\"}",\n  "method": "POST"\n});');
    expect(await fromMenu('Copiar cURL (Windows)')).toBe('curl "https://api.exemplo.com/api/pedidos?x=1" ^\n  -H "Content-Type: application/json" ^\n  -H "X-Nome: d\'Ávila" ^\n  --data-raw "{\\"a\\":\\"it\'s\\"}"');
    expect(await fromMenu('Copiar requisição e resposta')).toContain('Cabeçalhos da resposta');
    const content = page.getByRole('group', { name: 'Ações do conteúdo' }).last();
    await expect(page.getByTestId('json-tree').last()).toHaveCSS('border-top-width', '0px');
    await page.getByRole('group', { name: 'Formato do conteúdo' }).last().getByRole('button', { name: 'Original' }).click();
    await content.getByRole('button', { name: 'Copiar conteúdo' }).click();
    expect(await page.evaluate(() => window.__copied)).toBe('{"ok":true}');
    await expect(content.getByRole('status')).toHaveText('Copiado');
  } finally { await runner.close(); }
});

test('excluir sessão em andamento diz "Pare a sessão antes de excluir" e o aviso some ao refazer a ação', async () => {
  const data = fixture();
  const ended = '33333333-3333-4333-8333-333333333333';
  data.sessions.push({ id: ended, repositoryId: 'ended.app', state: 'FAILED', stage: 'dsv', platform: 'web', createdAt: '2026-10-30T10:00:00Z' });
  data.keepOnRemove = { [ended]: 'LIVE' };
  const runner = await start(data);
  try {
    const { page } = runner;
    await showAll(page);
    await page.getByRole('region', { name: 'Sessões anteriores' }).getByRole('checkbox').last().check();
    await page.getByRole('button', { name: 'Excluir (1)' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Excluir' }).click();
    await expect(page.getByTestId('remove-live')).toContainText('Pare a sessão antes de excluir');
    data.keepOnRemove = {};
    await runner.update();
    await page.getByRole('region', { name: 'Sessões anteriores' }).getByRole('checkbox').last().check();
    await page.getByRole('button', { name: 'Excluir (1)' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Excluir' }).click();
    await expect(page.getByTestId('remove-live')).toHaveCount(0);
  } finally { await runner.close(); }
});
