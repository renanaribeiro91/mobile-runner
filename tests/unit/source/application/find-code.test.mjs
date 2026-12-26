import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { findCode } from '../../../../src/contexts/source/application/find-code.mjs';
import { searchPlaces } from '../../../../src/contexts/sessions/application/view/code-of-session.mjs';
import { readTerm } from '../../../../src/contexts/source/domain/search/code-search.mjs';

const git = (root, ...args) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { encoding: 'utf8' }).trim();
async function project(t, files) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'mr-code-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const write = async (file, text) => { await mkdir(path.dirname(path.join(root, file)), { recursive: true }); await writeFile(path.join(root, file), text); };
  git(root, 'init', '-q');
  for (const [file, text] of Object.entries(files)) await write(file, text);
  git(root, 'add', '-A'); git(root, 'commit', '-qm', 'base');
  return { root, write, sha: git(root, 'rev-parse', 'HEAD') };
}
const LOJA = {
  '.gitignore': 'node_modules\nignorado.ts\n',
  'src/app/app.routes.ts': "export const routes = [\n  { path: 'pedidos', loadComponent: () => import('./pedidos/pedidos.page') },\n];\n",
  'src/app/pedidos/pedidos.page.html': '<ion-title>{{ "pedidos.titulo" | translate }}</ion-title>\n<ion-item>Pedido {{ numero }}</ion-item>\n<ion-button>Não quero mais</ion-button>\n',
  'src/app/pedidos/pedidos.page.ts': "export class PedidosPage {}\n",
  'src/app/pedidos/pedidos.service.ts': "  return this.http.get<Pedido[]>(`${this.api}/v1/pedidos/${id}/itens`);\n",
  'src/app/pedidos/pedidos.page.spec.ts': "expect('Não quero mais');\n",
  'src/assets/i18n/pt.json': JSON.stringify({ pedidos: { titulo: 'Meus pedidos' } }, null, 2),
  'dist/main.js': 'var a="Não quero mais";\n',
};
const find = async (place, ...terms) => (await findCode({ terms, places: [{ project: 'loja', ...place }] })).results;
const spots = result => result.places.map(place => `${place.file}:${place.line}`);

test('um fluxo inteiro em uma chamada: a rota, o texto que vem da tradução, o botão e a chamada com número no meio', async t => {
  const { root } = await project(t, LOJA);
  const [route, title, button, call] = await find({ root }, '/pedidos', 'Meus pedidos', 'Não quero mais', 'GET https://api.exemplo.com/v1/pedidos/123/itens?pagina=1');
  assert.deepEqual([spots(route)[0], route.places[0].why], ['src/app/app.routes.ts:2', 'define a rota']);
  assert.deepEqual([spots(title)[0], title.places[0].why], ['src/app/pedidos/pedidos.page.html:1', 'usa a tradução pedidos.titulo']);
  assert.deepEqual(spots(button), ['src/app/pedidos/pedidos.page.html:3']);
  assert.equal(button.places[0].code, 'src/app/pedidos/pedidos.page.ts');
  assert.deepEqual([spots(call)[0], call.places[0].why], ['src/app/pedidos/pedidos.service.ts:1', 'faz a chamada']);
});

test('texto sem acento e texto que o app completa também são achados, o segundo dito como parecido', async t => {
  const { root } = await project(t, LOJA);
  const [plain, filled, nothing] = await find({ root }, 'nao quero mais', 'Pedido 02', 'isto não existe aqui');
  assert.deepEqual(spots(plain), ['src/app/pedidos/pedidos.page.html:3']);
  assert.ok(filled.places.every(place => place.partial));
  assert.ok(spots(filled).includes('src/app/pedidos/pedidos.page.html:2'));
  assert.deepEqual(nothing.places, []);
});

test('procura na pasta como ela está agora ou no commit que a sessão de branch roda, sem trazer ignorados nem segredos', async t => {
  const { root, write, sha } = await project(t, LOJA);
  await write('src/app/novo.ts', "const aviso = 'Texto novo';\n");
  await write('ignorado.ts', "const aviso = 'Texto novo';\n");
  await write('.env.local', 'AVISO=Texto novo\n');
  assert.deepEqual(spots((await find({ root }, 'Texto novo'))[0]), ['src/app/novo.ts:1']);
  assert.deepEqual((await find({ root, sha }, 'Texto novo'))[0].places, []);
  const [button] = await find({ root, sha }, 'Não quero mais');
  assert.deepEqual([spots(button)[0], button.places[0].code], ['src/app/pedidos/pedidos.page.html:3', 'src/app/pedidos/pedidos.page.ts']);
});

test('os outros projetos só respondem pelo que os da sessão não têm, e um que não dá para ler é dito sem derrubar a busca', async t => {
  const loja = await project(t, LOJA), conta = await project(t, { 'src/conta.html': '<b>Minha conta</b><b>Não quero mais</b>\n' });
  const done = await findCode({ terms: ['Não quero mais', 'Minha conta'], places: [{ project: 'loja', root: loja.root }, { project: 'sumiu', root: path.join(loja.root, 'nada') }], others: [{ project: 'conta', root: conta.root }] });
  assert.deepEqual(done.results.map(result => result.places.map(place => place.project)), [['loja'], ['conta']]);
  assert.deepEqual(done.unread, ['sumiu']);
});

test('a resposta fica curta: três lugares por termo, uma linha enorme é cortada em volta do termo e termo inválido é recusado', async t => {
  const { root } = await project(t, Object.fromEntries(Array.from({ length: 6 }, (_, at) => [`src/t${at}.ts`, `${'x'.repeat(1500)} "Comprar agora" ${'y'.repeat(1500)}\n`])));
  const [result] = await find({ root }, 'Comprar agora');
  assert.equal(result.places.length, 3);
  assert.equal(result.more, 3);
  assert.ok(result.places.every(place => place.text.length < 170 && place.text.includes('Comprar agora')));
  for (const terms of [[], ['a'], ['duas\nlinhas'], Array(11).fill('termo')]) await assert.rejects(findCode({ terms, places: [] }), { code: 'CODE_SEARCH_TERMS' });
});

test('o endereço perde servidor, consulta e ids; o termo que começa com traço não vira opção do Git', async t => {
  assert.deepEqual(readTerm('GET https://api.exemplo.com/v1/pedidos/123/itens?x=1').tries, ['v1/pedidos', 'pedidos']);
  assert.deepEqual(readTerm('Entrar ou sair').tries, ['Entrar ou sair']);
  const { root } = await project(t, { 'a.ts': "run('--upload-pack')\n" });
  assert.deepEqual(spots((await find({ root }, '--upload-pack'))[0]), ['a.ts:1']);
});

test('cada projeto da sessão é lido como ela o roda: o principal na pasta, o ligado no commit da branch dele; os demais vêm depois', () => {
  const registered = ['outro', 'pagamentos', 'loja'].map(id => ({ id, checkoutPath: `/work/${id}` }));
  const { places, others } = searchPlaces(registered, [{ repositoryId: 'loja', sourceMode: 'local', commitSha: 'a1' }, { repositoryId: 'pagamentos', sourceMode: 'ref', commitSha: 'b2' }, { repositoryId: 'removido' }]);
  assert.deepEqual(places, [{ project: 'loja', root: '/work/loja' }, { project: 'pagamentos', root: '/work/pagamentos', sha: 'b2' }]);
  assert.deepEqual(others, [{ project: 'outro', root: '/work/outro' }]);
});
