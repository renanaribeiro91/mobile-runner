import test from 'node:test';
import assert from 'node:assert/strict';
import { activityText } from '../../../../../../src/contexts/devices/domain/screen/activity/activity-text.mjs';
import { assignRefs, createRefTable, resolveRef } from '../../../../../../src/contexts/devices/domain/screen/tree/nodes/refs.mjs';
import { compactText, observationHeader } from '../../../../../../src/contexts/devices/domain/screen/tree/nodes/text.mjs';
import { contentSignature, filterNodes, flatten } from '../../../../../../src/contexts/devices/domain/screen/tree/nodes/nodes.mjs';
import { pruneTree } from '../../../../../../src/contexts/devices/domain/screen/tree/pruning/prune.mjs';
import { safeUrl } from '../../../../../../src/contexts/devices/domain/screen/activity/safe-url.mjs';
import { LIMITS } from '../../../../../../src/contexts/devices/domain/screen/tree/nodes/tree.constants.mjs';

const rect = (x, y, w = 100, h = 40) => ({ x, y, w, h });
const web = (key, role, name, at, extra = {}) => ({ key, role, name, rect: at, source: 'web', ...extra });
const native = (role, name, at, extra = {}) => ({ role, name, rect: at, source: 'native', id: extra.id, cls: extra.cls, children: extra.children ?? [] });
const refsOf = nodes => flatten(nodes).map(node => node.ref);

test('o ref segue o elemento entre observações e um ref morto nunca volta', () => {
  const table = createRefTable();
  const first = assignRefs(table, [web('1', 'button', 'Entrar', rect(0, 0)), web('2', 'button', 'Sair', rect(0, 50))]);
  assert.deepEqual(refsOf(first), ['e1', 'e2']);
  const second = assignRefs(table, [web('2', 'button', 'Sair', rect(0, 80)), web('3', 'button', 'Novo', rect(0, 0))]);
  assert.deepEqual(refsOf(second), ['e2', 'e3'], 'Sair mantém e2 ao mudar de lugar; Novo não herda o e1 que morreu');
  assert.equal(resolveRef(table, 'e1'), undefined);
  assert.equal(resolveRef(table, 'e2').rect.y, 80);
  assert.deepEqual(refsOf(assignRefs(table, [web('3', 'button', 'Novo', rect(0, 0)), web('9', 'button', 'Outro', rect(0, 5))])), ['e3', 'e4']);
  assert.equal(table.obs, 3);
});

test('nó nativo é reconhecido por id, tipo, rótulo e posição entre irmãos, dentro do mesmo pai', () => {
  const list = (names, parent) => native('list', parent, rect(0, 0, 300, 600), { id: `lista-${parent}`, children: names.map(name => native('item', name, rect(0, 0), { id: 'linha', cls: 'Row' })) });
  const table = createRefTable();
  const one = assignRefs(table, [list(['A', 'A', 'B'], 'x'), list(['A'], 'y')]);
  const [x, y] = one;
  assert.equal(new Set(refsOf(one)).size, 6, 'duas linhas "A" no mesmo pai e uma "A" em outro pai têm refs diferentes');
  const again = assignRefs(table, [list(['A', 'A', 'B'], 'x'), list(['A'], 'y')]);
  assert.deepEqual(refsOf(again), refsOf(one));
  const renamed = assignRefs(table, [list(['A', 'A', 'C'], 'x'), list(['A'], 'y')]);
  assert.deepEqual(refsOf(renamed).slice(0, 3), refsOf(one).slice(0, 3));
  assert.notEqual(refsOf(renamed)[3], refsOf(again)[3], 'mudou o rótulo: é outro elemento');
  assert.equal(refsOf(renamed)[4], refsOf(again)[4], 'a lista irmã não é afetada');
  assert.equal(x.children.length + y.children.length, 4);
});

test('poda: passagem some, texto longo é cortado, valor de campo seguro nunca aparece', () => {
  const tree = [web('1', 'generic', undefined, rect(0, 0, 400, 800), { children: [web('2', 'generic', undefined, rect(0, 0), { children: [
    web('3', 'textbox', 'x'.repeat(200), rect(0, 0), { value: 'v'.repeat(500), actions: ['type'] }),
    web('4', 'textbox', 'Senha', rect(0, 50), { value: 'segredo', state: { secure: true }, actions: ['type'] }),
  ] })] })];
  const { nodes, omitted } = pruneTree(assignRefs(createRefTable(), tree));
  assert.equal(omitted, 0);
  assert.deepEqual(nodes.map(node => node.role), ['textbox', 'textbox']);
  assert.equal(nodes[0].name.length, LIMITS.name);
  assert.equal(nodes[0].value.length, LIMITS.value);
  assert.equal(nodes[1].value, undefined);
  assert.doesNotMatch(JSON.stringify(nodes), /segredo/);
});

test('mais de 20 irmãos parecidos viram um resumo com a contagem', () => {
  const buttons = Array.from({ length: 27 }, (_, index) => web(String(index), 'button', `Item ${index}`, rect(0, index * 50), { actions: ['tap'] }));
  const { nodes, omitted } = pruneTree(assignRefs(createRefTable(), buttons));
  assert.equal(nodes.length, 21);
  assert.equal(nodes.at(-1).note, '… +7 itens parecidos (use scroll ou root)');
  assert.equal(omitted, 7);
});

test('o corte de um calendário tira dias, não os botões que vêm depois deles', () => {
  const row = (key, children) => web(key, 'generic', key, rect(0, 0), { actions: ['tap'], children });
  const days = Array.from({ length: 18 }, (_, index) => web(`d${index}`, 'button', `Dia ${index + 1}`, rect(0, index), { actions: ['tap'] }));
  const { nodes, omitted } = pruneTree(assignRefs(createRefTable(), [row('mês', days), row('rodapé', [web('c', 'button', 'Cancelar', rect(0, 0), { actions: ['tap'] }), web('o', 'button', 'Ok', rect(0, 0), { actions: ['tap'] })])]), { maxNodes: 12 });
  const names = flatten(nodes).map(node => node.name);
  assert.equal(names.length, 12);
  assert.ok(names.includes('Cancelar') && names.includes('Ok') && names.includes('Dia 8'), names.join(', '));
  assert.equal(omitted, 10);
});

test('o teto de nós corta por nível e diz quantos ficaram de fora', () => {
  const deep = web('0', 'list', 'Lista', rect(0, 0), { actions: ['scroll'], children: Array.from({ length: 5 }, (_, index) => web(String(index + 1), 'listitem', `L${index}`, rect(0, index), { actions: ['tap'], children: [web(`c${index}`, 'button', `B${index}`, rect(0, index), { actions: ['tap'] })] })) });
  const { nodes, omitted } = pruneTree(assignRefs(createRefTable(), [deep, web('z', 'button', 'Fora', rect(0, 900), { actions: ['tap'] })]), { maxNodes: 4 });
  assert.equal(flatten(nodes).length, 4);
  assert.deepEqual(nodes.map(node => node.name), ['Lista', 'Fora']);
  assert.equal(omitted, 8);
});

test('poda: o texto que só repete o nome do botão sai; o que diz outra coisa fica', () => {
  const text = name => ({ role: 'text', name, rect: rect(0, 0), source: 'web', children: [] });
  const { nodes, omitted } = pruneTree([{ role: 'button', name: 'Consultar', actions: ['tap'], rect: rect(0, 0), source: 'web', children: [text('Consultar'), text('Novo')] }]);
  assert.deepEqual(nodes[0].children.map(node => node.name), ['Novo']);
  assert.equal(omitted, 0);
});

test('texto compacto: uma linha por nó, recuo por nível, sinalizadores e limite duro de caracteres', () => {
  const tree = assignRefs(createRefTable(), [web('1', 'form', 'Acesso', rect(0, 0, 300, 200), { children: [
    web('2', 'textbox', 'CPF', rect(10, 10), { value: '123', state: { focused: true }, actions: ['type'] }),
    web('3', 'button', 'Entrar', rect(10, 60), { state: { disabled: true }, actions: ['tap'] }),
    web('4', 'frame', undefined, rect(0, 100), { opaque: 'iframe de outra origem' })] })]);
  const { nodes } = pruneTree(tree);
  assert.equal(compactText(nodes, 'obs 1'), ['obs 1', '[e1] form "Acesso" 0,0 300x200 web', '  [e2] textbox "CPF" = "123" 10,10 100x40 web {focused}', '  [e3] button "Entrar" 10,60 100x40 web {disabled}', '  [e4] frame 0,100 100x40 web opaque:iframe de outra origem'].join('\n'));
  const wide = Array.from({ length: 600 }, (_, index) => ({ ref: `e${index}`, role: 'text', name: `texto ${'a'.repeat(60)} ${index}`, rect: rect(0, index), source: 'web', children: [] }));
  const long = compactText(wide, 'h');
  assert.ok(long.length <= LIMITS.chars + 100);
  assert.match(long, /linhas cortadas pelo limite de texto/);
});

test('cabeçalho resume a leitura e diz o que faltou', () => {
  assert.equal(observationHeader({ obs: 17, platform: 'android', screen: { w: 1080, h: 2400 }, count: 212, omitted: 480, missing: [{ part: 'native.tree', reason: 'a tela nunca fica parada' }] }),
    'obs 17 · android · 1080x2400 · 212 nós · omitidos 480 · sem: native.tree (a tela nunca fica parada)');
  assert.equal(observationHeader({ obs: 1, platform: 'web', count: 3, omitted: 0 }), 'obs 1 · web · 3 nós');
});

test('filtro por texto e papel devolve nós soltos; assinatura de conteúdo ignora barra de status e de navegação', () => {
  const tree = assignRefs(createRefTable(), [web('1', 'list', 'L', rect(0, 0), { children: [web('2', 'button', 'Entrar agora', rect(0, 500)), web('3', 'link', 'entrar', rect(0, 600))] })]);
  assert.deepEqual(filterNodes(tree, { text: 'ENTRAR' }).map(node => node.name), ['Entrar agora', 'entrar']);
  assert.deepEqual(filterNodes(tree, { text: 'entrar', role: 'link' }).map(node => node.role), ['link']);
  const screen = { h: 1000 };
  const bar = web('b', 'text', '10:41', rect(0, 10));
  assert.equal(contentSignature([bar, web('c', 'text', 'Olá', rect(0, 400))], screen), contentSignature([{ ...bar, name: '10:42' }, web('c', 'text', 'Olá', rect(0, 400))], screen));
  assert.notEqual(contentSignature([web('c', 'text', 'Olá', rect(0, 400))], screen), contentSignature([web('c', 'text', 'Olá', rect(0, 420))], screen));
});

test('o texto da atividade é em PT-BR e não leva o que foi digitado nem parâmetros de endereço', () => {
  assert.equal(activityText('tap', { role: 'button', name: 'Entrar' }), 'Tocou em "Entrar"');
  assert.equal(activityText('type', { name: 'CPF' }, { text: '12345678900' }), 'Digitou no campo CPF');
  assert.equal(activityText('scroll', {}, { direction: 'down' }), 'Rolou para baixo');
  assert.equal(activityText('press', {}, { key: 'home' }), 'Apertou Início');
  assert.equal(activityText('navigate', {}, { url: 'https://x.test/consultas?token=abc#f' }), 'Abriu /consultas');
  assert.equal(activityText('tap', undefined, { at: true }), 'Tocou em a tela');
  assert.equal(activityText('tap', { role: 'button', name: 'Entrar', reencontrado: '"Entrar"' }), 'Tocou em "Entrar" (reencontrado na tela atual)');
  assert.equal(activityText('tap', { role: 'button', name: 'Permitir', state: { dialog: true } }), 'Tocou em "Permitir" no alerta do sistema');
  assert.equal(activityText('tap', { role: 'button', name: 'Wi-Fi', state: { system: true } }), 'Tocou em "Wi-Fi"');
  assert.deepEqual(safeUrl('https://u:p@x.test/a/b?q=1'), { url: 'https://x.test/a/b', path: '/a/b' });
  assert.equal(safeUrl('javascript:alert(1)'), null);
});

test('valor nulo vindo do WebKit (null no JSON) não vira o texto "null" na árvore', () => {
  const { nodes } = pruneTree([{ role: 'text', name: 'Título', value: null, rect: { x: 0, y: 0, w: 10, h: 10 }, source: 'web', children: [] }]);
  assert.equal(nodes[0].value, undefined);
});
