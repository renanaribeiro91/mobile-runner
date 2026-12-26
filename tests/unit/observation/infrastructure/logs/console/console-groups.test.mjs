import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createCollector } from '../../../../../../src/contexts/observation/infrastructure/capture/collection/collector/cdp-collector.mjs';
import { formatConsole } from '../../../../../../src/contexts/observation/infrastructure/logs/console/console-format.mjs';
import { createConsoleGroups } from '../../../../../../src/contexts/observation/infrastructure/logs/console/console-groups.mjs';
import { observedLog } from '../../../../../../src/contexts/observation/infrastructure/capture/collection/events/web-events.mjs';
import { observeScript } from '../../../../../../src/contexts/observation/infrastructure/capture/page/bootstrap/page-bootstrap.mjs';
import { buildItems, groupLines } from '../../../../../../ui/src/features/sessions/logs/reading/model/log-model.ts';

const show = value => typeof value === 'string' ? value : JSON.stringify(value);

test('substituições do console: %c some com o CSS, %s %d %i %f %o %O pegam os argumentos e %% é o sinal', () => {
  assert.equal(formatConsole(['%cnative %cFirebaseAnalytics.logEvent (#1)', 'font-weight: lighter; color: gray', 'font-weight: bold'], show).text, 'native FirebaseAnalytics.logEvent (#1)');
  assert.equal(formatConsole(['%s tem %d itens (%i, %f) em 100%%', 'lista', 3, 4.9, 1.5], show).text, 'lista tem 3 itens (4, 1.5) em 100%');
  assert.equal(formatConsole(['%o e %O', { a: 1 }, [2]], show).text, '{"a":1} e [2]');
  assert.deepEqual(formatConsole(['%s', 'x', { sobra: true }], show).items, ['x', { sobra: true }]);
  assert.equal(formatConsole(['%s e %s', 'um'], show).text, 'um e %s', 'sem argumento sobrando, o marcador fica como está');
  assert.equal(formatConsole(['100% certo', 1], show).text, '100% certo 1');
});

test('o grupo abre um nível, as linhas seguintes ficam dentro e o fim nunca vira linha', () => {
  const groups = createConsoleGroups();
  const line = (message, group) => groups.take({ message }, { group });
  assert.deepEqual(line('fora'), { message: 'fora' });
  assert.deepEqual(line('A', 'collapsed').detail.group, { path: ['A'], collapsed: true, start: true });
  assert.deepEqual(line('dentro').detail.group, { path: ['A'] });
  assert.deepEqual(line('B\nsegunda', 'start').detail.group, { path: ['A', 'B'], start: true });
  assert.deepEqual(line('mais fundo').detail.group, { path: ['A', 'B'] });
  assert.equal(line('', 'end'), null);
  assert.deepEqual(line('em A').detail.group, { path: ['A'] });
  assert.equal(line('', 'end'), null);
  assert.deepEqual(line('fora de novo'), { message: 'fora de novo' });
  assert.equal(line('', 'end'), null, 'um fim a mais não quebra nada');
  line('C', 'start'); groups.reset();
  assert.deepEqual(line('depois do recarregar'), { message: 'depois do recarregar' });
});

test('grupos fundos demais não crescem sem limite e fecham no lugar certo', () => {
  const groups = createConsoleGroups();
  for (let level = 0; level < 20; level++) groups.take({ message: `g${level}` }, { group: 'start' });
  assert.equal(groups.take({ message: 'x' }, {}).detail.group.path.length, 8);
  for (let level = 0; level < 12; level++) groups.take({ message: '' }, { group: 'end' });
  assert.equal(groups.take({ message: 'y' }, {}).detail.group.path.length, 8);
  for (let level = 0; level < 8; level++) groups.take({ message: '' }, { group: 'end' });
  assert.deepEqual(groups.take({ message: 'z' }, {}), { message: 'z' });
});

test('o coletor entrega grupo e texto formatado, sem CSS, na mesma regra do CDP e do WebKit', async () => {
  const batches = [];
  const collector = createCollector({ command: async () => ({}), emit: events => batches.push(...events), flushMs: 60000 });
  const string = value => ({ type: 'string', value });
  collector.onMessage('Runtime.consoleAPICalled', { type: 'startGroupCollapsed', args: [string('%cnative %cSQLite.query (#7)'), string('color: gray'), string('font-weight: bold')] });
  collector.onMessage('Runtime.consoleAPICalled', { type: 'log', args: [string('dentro')] });
  collector.onMessage('Runtime.consoleAPICalled', { type: 'endGroup', args: [string('console.groupEnd')] });
  collector.onMessage('Console.messageAdded', { message: { type: 'startGroup', level: 'log', text: '', parameters: [string('%cwk'), string('color: red')] } });
  for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve));
  collector.flush();
  assert.deepEqual(batches.map(({ level, group, text }) => [level, group, text]), [['log', 'collapsed', 'native SQLite.query (#7)'], ['log', undefined, 'dentro'], ['log', 'end', ''], ['log', 'start', 'wk']]);
  assert.equal(observedLog(batches[2]), null, 'o fim não vira linha');
  assert.equal(observedLog({ kind: 'console', group: 'start', text: '' }).message, 'Grupo');
});

test('o script da página usa a mesma regra: grupo, fim e %c', async () => {
  const sent = [], timers = [];
  const consoleCalls = [];
  const console = Object.fromEntries(['log', 'info', 'debug', 'warn', 'error', 'group', 'groupCollapsed', 'groupEnd'].map(name => [name, (...args) => consoleCalls.push([name, args])]));
  const window = { addEventListener() {}, fetch: async (url, init) => { sent.push(...JSON.parse(init.body).events); return {}; }, location: { href: 'http://x/', origin: 'http://x' } };
  vm.runInNewContext(observeScript, { window, console, document: { head: null }, setTimeout: fn => { timers.push(fn); return 1; }, JSON, Error, Request: class {}, URL, Object, Array });
  console.groupCollapsed('%cnative %cX', 'color: gray', 'font-weight: bold');
  console.log('dentro');
  console.groupEnd();
  while (timers.length) { timers.shift()(); await new Promise(resolve => setImmediate(resolve)); }
  assert.deepEqual(sent.map(({ level, group, text }) => [level, group, text]), [['log', 'collapsed', 'native X'], ['log', undefined, 'dentro'], ['log', 'end', '']]);
  assert.equal(consoleCalls.length, 3, 'o console do app continua funcionando');
});

const item = (message, extra = {}) => ({ sessionId: 's', ts: '2026-01-01T00:00:00Z', channel: 'console', severity: 'info', message, ...extra });
const head = (message, path, collapsed) => item(message, { detail: { group: { path, start: true, ...(collapsed ? { collapsed } : {}) } } });
const member = (message, path) => item(message, { detail: { group: { path } } });

test('a lista dobra cada grupo no seu título, respeita o recolhido e conta as linhas de dentro', () => {
  const lines = groupLines([item('fora'), head('A', ['A'], true), member('a1', ['A']), head('B', ['A', 'B']), member('b1', ['A', 'B']), member('a2', ['A']), item('fim')], new Map());
  const view = (opened = new Map(), forceOpen = false) => buildItems(lines, new Map(), () => true, forceOpen, opened).map(entry => entry.kind === 'group' ? `${'>'.repeat(entry.depth + 1)}${entry.line.members[0].message}(${entry.count},${entry.open ? 'aberto' : 'fechado'})` : `${entry.depth}:${entry.line.members[0].message}`);
  assert.deepEqual(view(), ['0:fora', '>A(4,fechado)', '0:fim']);
  assert.deepEqual(view(new Map([[lines[1].key, true]])), ['0:fora', '>A(4,aberto)', '1:a1', '>>B(1,aberto)', '2:b1', '1:a2', '0:fim']);
  assert.deepEqual(view(new Map(), true).length, 7, 'busca ou filtro abre todos');
});

test('grupos iguais em seguida não viram um só, e linhas iguais dentro do mesmo grupo continuam somando', () => {
  const lines = groupLines([head('r', ['r']), member('undefined', ['r']), head('r', ['r']), member('undefined', ['r']), member('undefined', ['r'])], new Map());
  assert.deepEqual(lines.map(line => line.members.length), [1, 1, 1, 2]);
});

test('o status HTTP sai com o texto padrão e o resto continua só o número', async () => {
  const { statusLabel } = await import('../../../../../../ui/src/features/sessions/logs/reading/model/log-model.ts');
  assert.equal(statusLabel(200), '200 OK');
  assert.equal(statusLabel(404), '404 Not Found');
  assert.equal(statusLabel(299), '299');
});
