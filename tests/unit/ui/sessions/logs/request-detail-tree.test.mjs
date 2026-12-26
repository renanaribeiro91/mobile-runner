import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { rolldown } from 'rolldown';
import { argsAsJson, detailAsText } from '../../../../../src/contexts/observation/domain/report/session/session-report.mjs';

const sessions = path.resolve('ui/src/features/sessions/logs');
let dir, tree, detail, render;

// Each piece lives in its own file; one entry gathers what this test draws, so React and the shared modules are the same.
const pieces = {
  'tree.mjs': [['values/tree/components/ValueTree.tsx', 'ValueTree'], ['values/tree/components/JsonTree.tsx', 'JsonTree'], ['values/tree/model/value-node.ts', 'parseJsonNode, holdsData'], ['values/stack/components/StackTrace.tsx', 'StackTrace']],
  'detail.mjs': [['request/body/components/BodyView.tsx', 'BodyView'], ['request/detail/model/request-text.ts', 'requestAsText, responseCopyText, requestCopyText']],
};

async function load(out) {
  const entry = 'virtual:entry';
  const source = pieces[out].map(([file, names]) => `export { ${names} } from ${JSON.stringify(path.join(sessions, file))};`).join('\n');
  const plugin = { name: 'entry', resolveId: id => id === entry ? id : null, load: id => id === entry ? source : null };
  const bundle = await rolldown({ input: entry, plugins: [plugin], platform: 'node', logLevel: 'silent', external: [/^react(\/|$)/, /^react-dom(\/|$)/] });
  const file = path.join(dir, out);
  await bundle.write({ file, format: 'esm' });
  return import(pathToFileURL(file).href);
}

before(async () => {
  // Inside node_modules so the bundles resolve the same React the renderer below uses.
  await mkdir('node_modules/.tmp', { recursive: true });
  dir = await mkdtemp(path.resolve('node_modules/.tmp/mr-tsx-'));
  [tree, detail] = await Promise.all([load('tree.mjs'), load('detail.mjs')]);
  const server = await import('react-dom/server');
  const { createElement } = await import('react');
  render = (Component, props) => server.renderToStaticMarkup(createElement(Component, props));
});
after(() => rm(dir, { recursive: true, force: true }));

const body = (text, extra = {}) => ({ kind: 'text', size: text.length, contentType: 'application/json', text, ...extra });
const noop = () => {};

test('ValueTree: objeto vira árvore com as chaves e uma string com JSON abre como JSON', () => {
  const html = render(tree.ValueTree, { args: [{ $o: '', p: [['codigo', 500], ['ok', false]] }, '{"a":1}'] });
  assert.match(html, /data-testid="value-tree"/);
  assert.match(html, /codigo/);
  assert.match(html, /data-type="number"/);
  assert.match(html, /data-type="boolean"/);
  assert.match(html, /tree-json/);
});

test('ValueTree: parseJsonNode, holdsData e argsAsJson concordam sobre o que é JSON', () => {
  assert.equal(tree.parseJsonNode('{quebrado'), null);
  assert.deepEqual(tree.parseJsonNode('[1,2]'), { $a: 'Array', n: 2, p: [1, 2] });
  assert.equal(tree.holdsData('{"a":1}'), true);
  assert.equal(tree.holdsData('texto'), false);
  assert.equal(argsAsJson(['{"a":1}']), '{\n  "a": 1\n}');
  assert.equal(argsAsJson(['x', 2]), '[\n  "x",\n  2\n]');
});

test('ValueTree: estrutura grande começa fechada (como no DevTools)', () => {
  const p = Array.from({ length: 20 }, (_, at) => [`k${at}`, at]);
  assert.doesNotMatch(render(tree.JsonTree, { node: { $o: '', p } }), /<details class="tree" open/);
  assert.match(render(tree.JsonTree, { node: { $o: '', p: p.slice(0, 3) } }), /<details class="tree" open/);
});

test('ValueTree: pilha com uma linha por frame e arquivo:linha em destaque', () => {
  const stack = [{ function: 'carregar', url: 'http://x/app/main.js?v=1', line: 10, column: 4 }, { function: '', url: 'http://x/a.js', line: 2, column: 1 }];
  const html = render(tree.StackTrace, { detail: { stack } });
  assert.equal(html.match(/<li>/g).length, 2);
  assert.match(html, /main\.js:10/);
  assert.match(html, /\(anônima\)/);
  assert.equal(detailAsText({ stack }).split('\n').length, 2);
});

test('BodyView: JSON abre formatado como árvore e Original só aparece onde há o que formatar', () => {
  const html = render(detail.BodyView, { body: body('{"nome":"Ana"}'), label: 'Resposta', save: noop, onFail: noop });
  assert.match(html, /data-testid="json-tree"/);
  assert.match(html, /aria-pressed="true">Formatado/);
  assert.match(html, /Copiar conteúdo/);
  const plain = render(detail.BodyView, { body: body('olá', { contentType: 'text/plain' }), label: 'Resposta', save: noop, onFail: noop });
  assert.doesNotMatch(plain, /Original/);
});

test('BodyView: grande demais para formatar vem como chegou, binário mostra tipo e tamanho, formulário vira tabela', () => {
  const big = render(detail.BodyView, { body: body('x'.repeat(10), { size: 3 * 1024 * 1024 }), label: 'R', save: noop, onFail: noop });
  assert.match(big, /Grande demais para formatar/);
  const bin = render(detail.BodyView, { body: { kind: 'binary', size: 2048, contentType: 'image/png' }, label: 'R', save: noop, onFail: noop });
  assert.match(bin, /image\/png · 2 KB/);
  assert.match(bin, /Salvar arquivo/);
  const form = render(detail.BodyView, { body: body('a=1&b=dois+tres', { contentType: 'application/x-www-form-urlencoded' }), label: 'R', save: noop, onFail: noop });
  assert.match(form, /data-testid="pairs-table"/);
  assert.match(form, /dois tres/);
});

test('RequestDetail: textos de cópia seguem a visão formatada e o texto completo leva tudo', () => {
  const value = { method: 'POST', url: 'http://api/x?a=1', status: 200, durationMs: 12, requestHeaders: { 'content-type': 'application/json' }, responseHeaders: {},
    request: body('{"q":1}'), response: body('{"ok":true}') };
  assert.equal(detail.responseCopyText(value), '{\n  "ok": true\n}');
  assert.match(detail.requestCopyText(value), /^POST http:\/\/api\/x\?a=1\ncontent-type: application\/json\n\n\{"q":1\}$/);
  const all = detail.requestAsText(value);
  assert.match(all, /200 · 12 ms/);
  assert.match(all, /Cabeçalhos da resposta[\s\S]*\(nenhum\)/);
  assert.equal(detail.responseCopyText({ ...value, response: { kind: 'empty', size: 0 } }), null);
});
