import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../../../support/core/helpers.mjs';
import { eventId, newEventId } from '../../../../../../../src/contexts/observation/infrastructure/logs/reading/log-event.mjs';
import { createLogStore, onLogAppended } from '../../../../../../../src/contexts/observation/infrastructure/logs/storage/store/log-store.mjs';

test('store grava e filtra eventos sanitizados, limita tamanho e mantém HTTP sem texto bruto', async t => {
  const root = await fixture(t), store = createLogStore({ sessionRoot: root, sessionId: 's1', maxBytes: 300 });
  const event = { channel: 'build', severity: 'info', message: 'token=SENTINEL-1234567890', ts: '2026-10-30T00:00:00Z' };
  await store.append(event); await store.append({ ...event, channel: 'http', message: 'SENTINEL-1234567890', code: 'HTTP_OBSERVED' });
  assert.equal((await store.query({ channel: 'http' }))[0].message, 'HTTP HTTP_OBSERVED');
  const text = await readFile(path.join(root, 'events.jsonl'), 'utf8');
  assert(!text.includes('SENTINEL-1234567890')); assert(text.includes('[redigido]'));
  assert.equal(await store.append({ ...event, message: 'a'.repeat(400) }), false);
  assert.equal(store.status().dropped, 1);
  await store.append({ ...event, message: 'ok'.repeat(40) });
  const previous = await readFile(path.join(root, 'events.previous.jsonl'), 'utf8');
  assert(!previous.includes('SENTINEL-1234567890'));
  const reopened = createLogStore({ sessionRoot: root, sessionId: 's1', maxBytes: 300 });
  assert.equal((await reopened.query({ channel: 'http' })).length, 1);
  await assert.rejects(store.append({ ...event, channel: 'unknown' }), { code: 'LOG_RECORD_INVALID' });
  await store.close(); await reopened.close();
});

test('gravações concorrentes mantêm ordem e fechamento libera a gravação', async t => {
  const root = await fixture(t), store = createLogStore({ sessionRoot: root, sessionId: 's1' });
  await Promise.all(Array.from({ length: 50 }, (_, i) => store.append({ channel: 'runner', severity: 'info', message: String(i), ts: '2026-10-30T00:00:00Z' })));
  await store.close();
  const reopened = createLogStore({ sessionRoot: root, sessionId: 's1' });
  assert.deepEqual((await reopened.query()).map(event => event.message), Array.from({ length: 50 }, (_, i) => String(i)));
  assert.throws(() => store.append({ channel: 'runner', severity: 'info', message: 'late', ts: '2026-10-30T00:00:00Z' }), { code: 'LOG_STORE_CLOSED' });
  await reopened.close();
});

test('reabre volume maior que 10k com índice limitado e spool privado', async t => {
  const root = await fixture(t), sessionId = 's-volume';
  const store = createLogStore({ sessionRoot: root, sessionId, maxBytes: 2 * 1024 * 1024, maxIndexed: 500 });
  const record = { channel: 'build', severity: 'info', ts: '2026-10-30T00:00:00Z' };
  for (let i = 0; i < 10050; i++) await store.append({ ...record, message: `line=${i} token=CANARY-TEST-ONLY` });
  assert.equal(store.status().indexed, 500);
  await store.close();
  const file = path.join(root, 'events.jsonl');
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  assert(!(await readFile(file, 'utf8')).includes('CANARY-TEST-ONLY'));
  const reopened = createLogStore({ sessionRoot: root, sessionId, maxBytes: 2 * 1024 * 1024, maxIndexed: 500 });
  const events = await reopened.query();
  assert.equal(events.length, 500);
  assert.equal(events[0].message, 'line=9550 token=[redigido]');
  assert.equal(events.at(-1).message, 'line=10049 token=[redigido]');
  await reopened.close();
});

test('reabertura ignora linha gigante sem carregar seu conteúdo no índice', async t => {
  const root = await fixture(t), sessionId = 's-big';
  const valid = { sessionId, channel: 'runner', severity: 'info', ts: '2026-10-30T00:00:00Z', message: 'após linha grande' };
  await writeFile(path.join(root, 'events.jsonl'), `${'x'.repeat(1024 * 1024 + 1)}\n${JSON.stringify(valid)}\n`, { mode: 0o600 });
  const store = createLogStore({ sessionRoot: root, sessionId, maxBytes: 2 * 1024 * 1024 });
  assert.deepEqual((await store.query()).map(event => event.message), ['após linha grande']);
  assert.equal(store.status().dropped, 1);
  assert.equal(await store.append({ ...valid, message: 'x'.repeat(1024 * 1024 + 1) }), false);
  await store.close();
});

test('limita bytes do índice mesmo com eventos individualmente grandes', async t => {
  const root = await fixture(t), sessionId = 's-index-budget';
  const store = createLogStore({ sessionRoot: root, sessionId, maxBytes: 16 * 1024 * 1024 });
  const record = { channel: 'runner', severity: 'info', ts: '2026-10-30T00:00:00Z' };
  for (let i = 0; i < 16; i++) await store.append({ ...record, message: `${i}:` + 'x'.repeat(700 * 1024) });
  assert.equal(store.status().indexed, 11);
  assert((await store.query()).at(-1).message.startsWith('15:'));
  await store.close();
});

test('consumidor lento tem fila limitada e mantém replay íntegro em disco', async t => {
  const root = await fixture(t), sessionId = 's-slow';
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const delivered = [];
  const store = createLogStore({ sessionRoot: root, sessionId, batchSize: 2,
    onBatch: async events => { await gate; delivered.push(...events); },
  });
  const record = { channel: 'runner', severity: 'info', ts: '2026-10-30T00:00:00Z' };
  for (let i = 0; i < 12; i++) await store.append({ ...record, message: String(i) });
  assert.equal(store.status().dropped, 8);
  assert.equal((await store.query()).length, 12);
  release();
  await store.close();
  assert.deepEqual(delivered.map(event => event.message), ['0', '1', '2', '3']);
  const reopened = createLogStore({ sessionRoot: root, sessionId });
  assert.equal((await reopened.query()).length, 12);
  await reopened.close();
});

test('console e rede do app ficam como chegaram; o que o Runner escreve segue redigido', async t => {
  const root = await fixture(t), store = createLogStore({ sessionRoot: root, sessionId: 's1' });
  const ts = '2026-10-30T00:00:00Z';
  await store.append({ channel: 'console', severity: 'info', message: 'token=ABC123456789 Bearer XYZ', ts });
  await store.append({ channel: 'http', severity: 'info', message: 'GET 200 /a · 3 ms', ts });
  await store.append({ channel: 'build', severity: 'info', message: 'token=ABC123456789', ts });
  assert.equal((await store.query({ channel: 'console' }))[0].message, 'token=ABC123456789 Bearer XYZ');
  assert.equal((await store.query({ channel: 'http' }))[0].message, 'GET 200 /a · 3 ms');
  assert.match((await store.query({ channel: 'build' }))[0].message, /redigido/);
  await store.close();
});

const note = (message, extra = {}) => ({ channel: 'runner', severity: 'info', message, ts: '2026-10-30T00:00:00Z', ...extra });

test('o registro dá o mesmo armazenamento à sessão: escritor e leitor dividem o índice e a consulta não relê o arquivo', async t => {
  const { sessionLogStore, releaseLogStore } = await import('../../../../../../../src/contexts/observation/infrastructure/logs/storage/store/shared-log-stores.mjs');
  const root = await fixture(t), sessionId = 's-shared';
  t.after(() => releaseLogStore(root, sessionId));
  const writer = sessionLogStore({ sessionRoot: root, sessionId });
  const reader = sessionLogStore({ sessionRoot: root, sessionId, reader: true });
  assert.equal(reader, writer);
  for (let i = 0; i < 20; i++) await writer.append(note(`linha ${i}`));
  for (let i = 0; i < 30; i++) assert.equal((await reader.query()).length, 20);
  assert.equal(writer.status().loads, 1);
  await writer.close();
  assert.equal((await reader.query({ limit: 1 }))[0].message, 'linha 19');
  assert.equal(reader.status().loads, 1);
});

test('com 5.000 eventos: a primeira leitura carrega uma vez; os polls com cursor, com ou sem linha nova, não releem o arquivo e respondem rápido', async t => {
  const { sessionLogStore, releaseLogStore } = await import('../../../../../../../src/contexts/observation/infrastructure/logs/storage/store/shared-log-stores.mjs');
  const root = await fixture(t), sessionId = 's-5k';
  t.after(() => releaseLogStore(root, sessionId));
  const start = Date.parse('2026-10-30T00:00:00Z');
  const lines = Array.from({ length: 5000 }, (_, n) => JSON.stringify({ id: newEventId(start + n * 5), sessionId, channel: n % 3 ? 'console' : 'http', severity: 'info', message: `linha ${n}`, ts: new Date(start + n * 5).toISOString() }));
  await writeFile(path.join(root, 'events.jsonl'), `${lines.join('\n')}\n`);
  const store = sessionLogStore({ sessionRoot: root, sessionId, reader: true });
  const first = await store.query({ limit: 1000 });
  assert.equal(first.length, 1000);
  assert.equal(store.status().loads, 1);
  const cursor = first.at(-1).id;
  const writer = sessionLogStore({ sessionRoot: root, sessionId });
  const polled = performance.now();
  for (let i = 0; i < 50; i++) {
    assert.deepEqual(await store.query({ after: cursor, limit: 1000 }).then(events => events.length), i === 0 ? 0 : i);
    await writer.append(note(`novo ${i}`));
  }
  assert.equal(store.status().loads, 1, 'nenhum poll releu o arquivo');
  assert.ok((performance.now() - polled) / 50 < 20, 'cada poll responde em menos de 20 ms');
});

test('uma gravação de fora do processo é vista na consulta seguinte, com uma só recarga', async t => {
  const { sessionLogStore, releaseLogStore } = await import('../../../../../../../src/contexts/observation/infrastructure/logs/storage/store/shared-log-stores.mjs');
  const root = await fixture(t), sessionId = 's-external';
  t.after(() => releaseLogStore(root, sessionId));
  const store = sessionLogStore({ sessionRoot: root, sessionId });
  await store.append(note('de dentro'));
  const outside = createLogStore({ sessionRoot: root, sessionId });
  await outside.append(note('de fora', { id: '9'.repeat(9) + '-00' })); await outside.close();
  assert.deepEqual((await store.query()).map(event => event.message), ['de dentro', 'de fora']);
  await store.query();
  assert.equal(store.status().loads, 2);
});

test('um leitor de sessão gravada por outro processo lê só os bytes novos, sem recarregar', async t => {
  const root = await fixture(t), sessionId = 's-tail';
  const outside = createLogStore({ sessionRoot: root, sessionId });
  await outside.append(note('um'));
  const reader = createLogStore({ sessionRoot: root, sessionId });
  assert.deepEqual((await reader.query()).map(event => event.message), ['um']);
  await outside.append(note('dois')); await outside.append(note('tres'));
  assert.deepEqual((await reader.query()).map(event => event.message), ['um', 'dois', 'tres']);
  assert.equal(reader.status().loads, 1);
  await writeFile(path.join(root, 'events.jsonl'), '');
  assert.deepEqual(await reader.query(), []);
  assert.equal(reader.status().loads, 2);
  await outside.close(); await reader.close();
});

test('rotação continua valendo pelo registro e não força releitura', async t => {
  const { sessionLogStore, releaseLogStore, setLogMaxBytes } = await import('../../../../../../../src/contexts/observation/infrastructure/logs/storage/store/shared-log-stores.mjs');
  const root = await fixture(t), sessionId = 's-rotate';
  setLogMaxBytes(600);
  t.after(async () => { await releaseLogStore(root, sessionId); setLogMaxBytes(50 * 1024 * 1024); });
  const store = sessionLogStore({ sessionRoot: root, sessionId });
  for (let i = 0; i < 12; i++) await store.append(note(`linha ${String(i).padStart(2, '0')} ${'x'.repeat(60)}`));
  assert((await stat(path.join(root, 'events.previous.jsonl'))).size > 0);
  const events = await store.query();
  assert.equal(events.length, 12);
  assert.equal(events.at(-1).message.slice(0, 8), 'linha 11');
  assert.equal(store.status().loads, 1);
  const reopened = createLogStore({ sessionRoot: root, sessionId, maxBytes: 600 });
  const onDisk = await reopened.query();
  assert(onDisk.length > 0 && onDisk.length < 12);
  assert.equal(onDisk.at(-1).message, events.at(-1).message);
  await reopened.close();
});

test('leitores de sessões sem escritor ficam em poucos: o mais antigo fecha; soltar fecha e esquece', async t => {
  const { sessionLogStore, releaseLogStore } = await import('../../../../../../../src/contexts/observation/infrastructure/logs/storage/store/shared-log-stores.mjs');
  const roots = [];
  for (let i = 0; i < 5; i++) roots.push(await fixture(t));
  t.after(() => Promise.all(roots.map((root, i) => releaseLogStore(root, `s${i}`))));
  const readers = roots.map((root, i) => sessionLogStore({ sessionRoot: root, sessionId: `s${i}`, reader: true }));
  await readers[0].query();
  assert.throws(() => readers[0].append(note('tarde')), { code: 'LOG_STORE_CLOSED' });
  assert.notEqual(sessionLogStore({ sessionRoot: roots[0], sessionId: 's0', reader: true }), readers[0]);
  await readers[4].append(note('aberto'));
  await releaseLogStore(roots[4], 's4');
  assert.throws(() => readers[4].append(note('tarde')), { code: 'LOG_STORE_CLOSED' });
  assert.notEqual(sessionLogStore({ sessionRoot: roots[4], sessionId: 's4' }), readers[4]);
});

test('after devolve só o que veio depois do evento já visto, e um bloco de linhas guarda cada linha e a contagem', async t => {
  const root = await fixture(t), store = createLogStore({ sessionRoot: root, sessionId: 's1' });
  const base = { channel: 'build', severity: 'info', ts: '2026-10-30T00:00:00Z' };
  for (const message of ['um', 'dois', 'três']) await store.append({ ...base, message });
  const all = await store.query({});
  const seen = eventId(all[1]);
  assert.deepEqual((await store.query({ after: seen })).map(event => event.message), ['três']);
  assert.deepEqual(await store.query({ after: eventId(all[2]) }), []);
  await store.append({ ...base, severity: 'warn', lines: ['cabeçalho', '  item token=SEGREDO-123456'], count: 3, source: 'Passo 1 de 2: npm start' });
  const block = (await store.query({})).at(-1);
  assert.deepEqual(block.lines, ['cabeçalho', '  item token=[redigido]']);
  assert.equal(block.message, 'cabeçalho\n  item token=[redigido]');
  assert.equal(block.count, 3);
  assert.equal(block.source, 'Passo 1 de 2: npm start');
  await store.close();
});

test('lendo para frente com after e limit, cada página traz os mais antigos depois do cursor, e juntas cobrem tudo em ordem', async t => {
  const root = await fixture(t), store = createLogStore({ sessionRoot: root, sessionId: 's1', maxIndexed: 6000 });
  const base = { channel: 'console', severity: 'info', ts: '2026-10-30T00:00:00Z' };
  for (let n = 0; n < 5001; n++) await store.append({ ...base, message: `evento ${n}` });
  const first = await store.query({ limit: 1 });
  const all = await store.query({});
  const seen = [];
  let cursor = eventId(all[0]);
  for (;;) {
    const page = await store.query({ after: cursor, limit: 200 });
    if (!page.length) break;
    assert.ok(page.length <= 200);
    seen.push(...page.map(event => event.message));
    cursor = eventId(page.at(-1));
  }
  assert.equal(seen.length, 5000);
  assert.deepEqual(seen, all.slice(1).map(event => event.message));
  assert.equal(first.length, 1);
  await store.close();
});

test('o cursor segue a ordem de gravação, não a ordem dos ids: um id que ordena antes mas foi gravado depois não se perde', async t => {
  const root = await fixture(t), store = createLogStore({ sessionRoot: root, sessionId: 's1' });
  const base = { channel: 'http', severity: 'info', ts: '2026-10-30T00:00:00Z' };
  await store.append({ ...base, id: '000000002-00', message: 'gravado primeiro, id maior' });
  await store.append({ ...base, id: '000000001-00', message: 'gravado depois, id menor' });
  await store.append({ ...base, id: '000000003-00', message: 'terceiro' });
  assert.deepEqual((await store.query({ after: '000000002-00' })).map(event => event.message), ['gravado depois, id menor', 'terceiro']);
  assert.deepEqual((await store.query({ until: '000000002-00' })).map(event => event.message), ['gravado primeiro, id maior']);
  assert.deepEqual((await store.query({ after: '000000001-00' })).map(event => event.message), ['terceiro']);
  await store.close();
});

test('a primeira abertura de uma sessão grande lê só o fim do arquivo: o índice guarda os eventos mais novos, na ordem, e atravessa o arquivo anterior', async t => {
  const root = await fixture(t);
  const line = (n, ts) => JSON.stringify({ id: `00000${String(n).padStart(4, '0')}-00`, sessionId: 's1', channel: 'console', severity: 'info', message: `evento ${n} ${'x'.repeat(300)}`, ts });
  const ts = '2026-10-30T00:00:00Z';
  await writeFile(path.join(root, 'events.previous.jsonl'), Array.from({ length: 5 }, (_, n) => line(n, ts)).join('\n') + '\n');
  await writeFile(path.join(root, 'events.jsonl'), Array.from({ length: 4000 }, (_, n) => line(5 + n, ts)).join('\n') + '\n');
  const store = createLogStore({ sessionRoot: root, sessionId: 's1', maxIndexed: 4003 });
  const shown = await store.query({ limit: 4003 });
  assert.equal(shown.length, 4003);
  const number = item => Number(item.message.split(' ')[1]);
  assert.equal(number(shown[0]), 2);
  assert.equal(number(shown.at(-1)), 4004);
  assert.deepEqual((await store.query({ limit: 2 })).map(number), [4003, 4004]);
  const wide = createLogStore({ sessionRoot: root, sessionId: 's1' });
  assert.equal((await wide.query({})).length, 4005);
  await store.close(); await wide.close();
});

const IDLE_SCAN_MS = 36;

test('a primeira consulta de uma sessão de 100 mil eventos (29 MB) abre em menos de 150 ms numa máquina parada (o tempo é corrigido pela carga do momento)', async t => {
  const root = await fixture(t);
  const ts = '2026-10-30T00:00:00Z';
  await writeFile(path.join(root, 'events.jsonl'), Array.from({ length: 100000 }, (_, n) => JSON.stringify({ id: `00${String(n).padStart(7, '0')}-00`, sessionId: 's1', channel: 'console', severity: 'info', message: `evento ${n} ${'x'.repeat(120)}`, ts })).join('\n') + '\n');
  // A fixed piece of work (reading and parsing this file) took IDLE_SCAN_MS on a quiet machine: the same work taking longer now says how busy the machine is, and the query time is scaled back by that.
  const scanStarted = performance.now();
  const everything = (await readFile(path.join(root, 'events.jsonl'), 'utf8')).split('\n').filter(Boolean).map(line => JSON.parse(line));
  const scan = performance.now() - scanStarted;
  assert.equal(everything.length, 100000);
  const store = createLogStore({ sessionRoot: root, sessionId: 's1' });
  const started = performance.now();
  const shown = await store.query({ limit: 500 });
  const elapsed = performance.now() - started;
  assert.equal(shown.length, 500);
  const quiet = elapsed * Math.min(1, IDLE_SCAN_MS / scan);
  assert(quiet < 150, `a consulta fria levou ${elapsed.toFixed(0)} ms (${quiet.toFixed(0)} ms numa máquina parada; a leitura de referência levou ${scan.toFixed(0)} ms)`);
  await store.close();
});

test('o log nativo tem retenção própria: milhares de linhas do aparelho nunca tiram runner, build, console nem rede da janela, nem ao reabrir', async t => {
  const root = await fixture(t), store = createLogStore({ sessionRoot: root, sessionId: 's1' });
  const at = { severity: 'info', ts: '2026-10-30T00:00:00Z' };
  await store.append({ ...at, channel: 'runner', message: 'preparando' });
  await store.append({ ...at, channel: 'build', message: 'compilando' });
  for (let n = 0; n < 3600; n++) await store.append({ ...at, channel: 'ios', message: `nativo ${n}` });
  await store.append({ ...at, channel: 'console', message: 'erro ao iniciar aplicação' });
  await store.append({ ...at, channel: 'http', message: 'GET 200 /x' });
  const kinds = events => Object.fromEntries(['runner', 'build', 'console', 'http', 'ios'].map(channel => [channel, events.filter(event => event.channel === channel).length]));
  assert.deepEqual(kinds(await store.query({})), { runner: 1, build: 1, console: 1, http: 1, ios: 3000 });
  await store.close();
  const reopened = createLogStore({ sessionRoot: root, sessionId: 's1' });
  assert.deepEqual(kinds(await reopened.query({})), { runner: 1, build: 1, console: 1, http: 1, ios: 3000 });
  await reopened.close();
});

test('um cursor já expulso do índice devolve só o que veio depois dele, sem repetir nem desordenar', async t => {
  const root = await fixture(t), store = createLogStore({ sessionRoot: root, sessionId: 's1' });
  const at = { severity: 'info', ts: '2026-10-30T00:00:00Z' };
  await store.append({ ...at, channel: 'runner', message: 'antes' });
  await store.append({ ...at, channel: 'ios', message: 'nativo antes' });
  const seen = await store.query({});
  const cursor = seen.at(-1).id;
  for (let n = 0; n < 3500; n++) await store.append({ ...at, channel: 'ios', message: `nativo ${n}` });
  const next = await store.query({ after: cursor, limit: 5000 });
  assert.equal(next.length, 3000);
  assert.equal(new Set(next.map(event => event.id)).size, 3000);
  assert(!next.some(event => seen.some(old => old.id === event.id)));
  assert.deepEqual(next.map(event => event.message).slice(0, 2), ['nativo 500', 'nativo 501']);
  await store.close();
});

test('ao reabrir, as linhas do aparelho carregam mesmo quando as demais já preenchem a vaga delas', async t => {
  const root = await fixture(t), store = createLogStore({ sessionRoot: root, sessionId: 's1' });
  const at = { severity: 'info', ts: '2026-10-30T00:00:00Z' };
  for (let n = 0; n < 10; n++) await store.append({ ...at, channel: 'ios', message: `nativo ${n}` });
  for (let n = 0; n < 12; n++) await store.append({ ...at, channel: 'runner', message: `passo ${n}` });
  await store.close();
  const reopened = createLogStore({ sessionRoot: root, sessionId: 's1', maxIndexed: 5 });
  const events = await reopened.query({});
  assert.equal(events.filter(event => event.channel === 'ios').length, 5);
  assert.equal(events.filter(event => event.channel === 'runner').length, 5);
  await reopened.close();
});

test('quem assiste os logs é avisado, com o id da sessão, a cada evento gravado e só dele', async t => {
  const root = await fixture(t), store = createLogStore({ sessionRoot: root, sessionId: 'aviso', maxBytes: 300 });
  const told = [];
  const stop = onLogAppended(sessionId => told.push(sessionId));
  const event = { channel: 'runner', severity: 'info', message: 'oi', ts: '2026-10-30T00:00:00Z' };
  await store.append(event);
  await store.append({ ...event, message: 'a'.repeat(400) });
  assert.deepEqual(told, ['aviso'], 'o evento recusado por tamanho não avisa ninguém');
  stop();
  await store.append(event);
  assert.deepEqual(told, ['aviso']);
  await store.close();
});
