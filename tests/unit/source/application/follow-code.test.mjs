import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { findCode } from '../../../../src/contexts/source/application/find-code.mjs';
import { followCode } from '../../../../src/contexts/source/application/follow-code.mjs';
import { addressOf } from '../../../../src/contexts/source/domain/search/code-names.mjs';
import { httpCalls } from '../../../../src/contexts/source/domain/search/http-calls.mjs';
import { neighbourProjects } from '../../../../src/contexts/source/infrastructure/git/search/code-grep.mjs';

async function projects(t, all) {
  const parent = await mkdtemp(path.join(os.tmpdir(), 'mr-path-'));
  t.after(() => rm(parent, { recursive: true, force: true }));
  return Object.fromEntries(await Promise.all(Object.entries(all).map(async ([project, files]) => {
    const root = path.join(parent, project);
    for (const [file, text] of Object.entries(files)) { await mkdir(path.dirname(path.join(root, file)), { recursive: true }); await writeFile(path.join(root, file), text); }
    execFileSync('git', ['init', '-q', root]);
    return [project, { project, root }];
  })));
}
async function follow(term, places, servers = []) {
  const { results: [{ places: [start] }] } = await findCode({ terms: [term], places });
  return followCode({ start, places, servers });
}
const spots = steps => steps.map(step => `${step.kind} ${step.project}/${step.file}:${step.line}${step.name ? ` ${step.name}` : ''}`);

const ANGULAR = {
  'src/app/app.routes.ts': "export const routes = [\n  {\n    path: 'pedidos',\n    loadComponent: () => import('./pedidos/pedidos.page').then(m => m.PedidosPage),\n  },\n];\n",
  'src/app/pedidos/pedidos.page.html': '<h1>Meus pedidos</h1>\n<ion-button\n  (click)="cancelar(pedido)">Cancelar pedido</ion-button>\n<ion-button (click)="avaliar()">Avaliar</ion-button>\n',
  'src/app/pedidos/pedidos.page.ts': `import { Component, inject } from '@angular/core';
import { PedidosService } from '@loja/pedidos';
import { AvaliacaoActions } from './avaliacao.actions';
export class PedidosPage {
  private pedidos = inject(PedidosService);
  constructor(private readonly store: Store) {}
  cancelar(pedido: Pedido): void {
    if (!pedido) { return; }
    this.enviarCancelamento(pedido.id);
  }
  private enviarCancelamento(id: string) {
    this.pedidos.cancelar(id).subscribe();
  }
  avaliar() { this.store.dispatch(AvaliacaoActions.enviar({ nota: 5 })); }
}
`,
  'libs/pedidos/src/pedidos.service.ts': `import { HttpClient } from '@angular/common/http';
export class PedidosService {
  private readonly api = '/v1/pedidos';
  constructor(private http: HttpClient) {}
  listar() { return this.http.get<Pedido[]>(this.api); }
  cancelar(id: string) {
    const form = this.form.get('motivo');
    return this.http.delete<void>(\`\${this.api}/\${id}/itens\`);
  }
}
`,
  'src/app/pedidos/avaliacao.actions.ts': "export const AvaliacaoActions = createActionGroup({});\n",
  'src/app/pedidos/avaliacao.effects.ts': `import { AvaliacaoActions } from './avaliacao.actions';
export class AvaliacaoEffects {
  enviar$ = createEffect(() => this.actions$.pipe(
    ofType(AvaliacaoActions.enviar),
    switchMap(({ nota }) => this.http.post(environment.api + '/avaliacoes', { nota })),
  ));
}
`,
};
const NEST = {
  'src/pedidos.controller.ts': `@Controller('pedidos')
export class PedidosController {
  constructor(private http: HttpService) {}
  @Get(':id/itens')
  itens() { return this.http.get('https://interno/pedidos'); }
  @Delete(':id/itens')
  cancelar() {}
}
`,
};

test('do botão ao servidor: tela, método do botão, serviço, chamada e a linha do servidor com o mesmo verbo', async t => {
  const { loja, servidor } = await projects(t, { loja: ANGULAR, servidor: NEST });
  const { calls } = await follow('Cancelar pedido', [loja], [servidor]);
  assert.equal(calls.length, 1);
  assert.deepEqual([calls[0].verb, calls[0].address, calls[0].server], ['DELETE', '/v1/pedidos/:x/itens', true]);
  assert.deepEqual(spots(calls[0].steps), [
    'tela loja/src/app/pedidos/pedidos.page.html:3', 'código loja/src/app/pedidos/pedidos.page.ts:7 cancelar', 'código loja/libs/pedidos/src/pedidos.service.ts:6 cancelar',
    'chamada loja/libs/pedidos/src/pedidos.service.ts:8', 'servidor servidor/src/pedidos.controller.ts:6']);
});

test('sem o código do servidor na máquina, a chamada é contada e o servidor não é inventado', async t => {
  const { loja } = await projects(t, { loja: ANGULAR });
  const { calls } = await follow('Cancelar pedido', [loja]);
  assert.equal(calls[0].server, false);
  assert.ok(calls[0].steps.every(step => step.kind !== 'servidor'));
});

test('a ação enviada para a store é seguida até quem a escuta, e a rota até a tela que ela abre', async t => {
  const { loja } = await projects(t, { loja: ANGULAR });
  const sent = await follow('Avaliar', [loja]);
  assert.deepEqual(sent.calls.map(call => `${call.verb} ${call.address}`), ['POST /avaliacoes']);
  const route = await follow('/pedidos', [loja]);
  assert.deepEqual(route.calls.map(call => `${call.verb} ${call.address}`).sort(), ['DELETE /v1/pedidos/:x/itens', 'POST /avaliacoes']);
});

test('React com Express, e Spring: o mesmo caminho, sem regra por projeto', async t => {
  const all = await projects(t, {
    site: {
      'src/Carrinho.tsx': "import { usePagamento } from './usePagamento';\nexport function Carrinho() {\n  const { finalizar } = usePagamento();\n  return <button onClick={finalizar}>Finalizar compra</button>;\n}\n",
      'src/usePagamento.ts': "import axios from 'axios';\nexport const usePagamento = () => {\n  const finalizar = async () => { await axios.post('/api/pagamentos', {}); };\n  return { finalizar };\n};\n",
    },
    express: { 'index.js': "const app = express();\naxios.post('/pagamentos');\napp.get('/pagamentos', lista);\napp.post('/pagamentos', cria);\n" },
    spring: { 'src/PagamentoController.java': '@RequestMapping("/pagamentos")\npublic class PagamentoController {\n  @GetMapping("/{id}")\n  public void um() {}\n  @PostMapping\n  public void cria() {}\n}\n' },
  });
  for (const [server, expected] of [['express', 'servidor express/index.js:4'], ['spring', 'servidor spring/src/PagamentoController.java:5']]) {
    const { calls } = await follow('Finalizar compra', [all.site], [all[server]]);
    assert.equal(spots(calls[0].steps).at(-1), expected);
  }
});

test('endereço montado em outro arquivo é dito como está escrito; o que não é chamada de rede fica fora', () => {
  const source = "carregar() {\n  this.form.get('nome');\n  params.get('id');\n  this.http.get(this.endpoints.montar());\n  fetch('/a/' + id, { method: 'PUT' });\n  http.request({ method: 'POST', url: `${BASE}/b?x=1` });\n}";
  assert.deepEqual(httpCalls(source, [{ from: 0, to: source.length }]).map(({ line, verb, written }) => [line, verb, addressOf(written, source) ?? written]), [[4, 'GET', 'this.endpoints.montar()'], [5, 'PUT', '/a/:x'], [6, 'POST', '/b']]);
});

test('os projetos ao lado são só os que têm Git, com limite', async t => {
  const all = await projects(t, { loja: ANGULAR, servidor: NEST, outro: { 'a.js': '' } });
  await mkdir(path.join(path.dirname(all.loja.root), 'solta'));
  assert.deepEqual((await neighbourProjects(all.loja.root, 10)).map(folder => path.basename(folder)).sort(), ['outro', 'servidor']);
  assert.equal((await neighbourProjects(all.loja.root, 1)).length, 1);
});

test('endereço que vem de constantes de outro arquivo é resolvido, também passando por uma variável; o efeito que só envia a ação fica fora', async t => {
  const { app } = await projects(t, { app: {
    'src/perfil.page.html': '<button (click)="salvar()">Salvar perfil</button>\n',
    'src/perfil.page.ts': "import { PerfilActions } from './perfil.actions';\nexport class PerfilPage extends BasePage {\n  salvar() { this.store.dispatch(PerfilActions.salvar()); }\n}\n",
    'src/perfil.effects.ts': `import { PerfilService } from './perfil.service';
export class PerfilEffects {
  outro$ = createEffect(() => this.actions$.pipe(ofType(PerfilActions.abrir), map(() => PerfilActions.salvar()), tap(() => this.http.get('/errado/um'))));
  salvar$ = createEffect(() => this.actions$.pipe(
    ofType(PerfilActions.salvar),
    switchMap(() => this.service.gravar()),
  ));
  constructor(private service: PerfilService) {}
}
`,
    'src/base.service.ts': "import { Enderecos } from './enderecos';\nexport class BaseService {\n  gravar() {\n    const url = `${this.base}${Enderecos.perfil.gravar}`;\n    return this.http.put(url, {});\n  }\n}\n",
    'src/perfil.service.ts': "import { BaseService } from './base.service';\nexport class PerfilService extends BaseService {}\n",
    'src/enderecos.ts': "export const Enderecos = {\n  conta: { gravar: '/conta' },\n  perfil: { gravar: 'perfil/dados' },\n};\n",
  } });
  const { calls } = await follow('Salvar perfil', [app]);
  assert.deepEqual(calls.map(call => `${call.verb} ${call.address}`), ['PUT /perfil/dados']);
});
