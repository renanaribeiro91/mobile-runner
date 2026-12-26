import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseUiDump } from '../../../../../../../src/contexts/devices/domain/screen/tree/sources/ui-dump.mjs';

const fixture = name => readFileSync(new URL(`../../../../../../fixtures/uiautomator/${name}`, import.meta.url), 'utf8');
const find = (nodes, predicate) => nodes.flatMap(node => [node, ...find(node.children, predicate)]).filter(predicate);

test('tela normal: papéis, nomes, estados, ações e retângulos em pixels da captura', () => {
  const { screen, nodes } = parseUiDump(fixture('home.xml'));
  assert.deepEqual(screen, { w: 1080, h: 2400, orientation: 'portrait', rotation: 0 });
  const title = find(nodes, node => node.id === 'br.com.exemplo.loja:id/title')[0];
  assert.deepEqual([title.role, title.name], ['text', 'Bem-vindo & olá']);
  const cpf = find(nodes, node => node.id?.endsWith(':id/cpf'))[0];
  assert.deepEqual([cpf.role, cpf.name, cpf.value, cpf.rect, cpf.state, cpf.actions], ['textbox', 'CPF', undefined, { x: 48, y: 300, w: 984, h: 120 }, { focused: true }, ['tap', 'type']]);
  const entrar = find(nodes, node => node.name === 'Entrar')[0];
  assert.deepEqual([entrar.role, entrar.state.disabled, entrar.cls, entrar.source], ['button', true, 'Button', 'native']);
  const lembrar = find(nodes, node => node.role === 'checkbox')[0];
  assert.deepEqual([lembrar.name, lembrar.state.checked], ['Lembrar de mim', true]);
  assert.equal(find(nodes, node => node.id?.endsWith(':id/content'))[0].state.scrollable, true);
  assert.equal(find(nodes, node => node.name === 'Compose')[0].role, 'button');
});

test('campo de senha é secure; pacotes do sistema levam system; escondidos saem', () => {
  const { nodes } = parseUiDump(fixture('home.xml'));
  const senha = find(nodes, node => node.id?.endsWith(':id/senha'))[0];
  assert.equal(senha.state.secure, true);
  assert.equal(senha.value, 'segredo', 'o parser entrega o texto; quem poda é o domínio da árvore');
  assert.equal(find(nodes, node => node.name === '12:30')[0].state.system, true);
  assert.equal(find(nodes, node => node.name === 'Entrar')[0].state.system, undefined);
  assert.deepEqual(find(nodes, node => ['Escondido', 'Fora'].includes(node.name)), []);
});

test('tela com WebView: o nó webview vem com o retângulo e o conteúdo nativo dele', () => {
  const { nodes } = parseUiDump(fixture('webview.xml'));
  const [view] = find(nodes, node => node.role === 'webview');
  assert.deepEqual(view.rect, { x: 0, y: 296, w: 1080, h: 2000 });
  assert.equal(view.children.length, 1);
});

test('saída de erro do uiautomator vira motivo, nunca árvore vazia', () => {
  assert.deepEqual(parseUiDump(fixture('idle.txt')), { error: 'IDLE' });
  assert.deepEqual(parseUiDump(fixture('no-root.txt')), { error: 'NO_ROOT' });
  assert.deepEqual(parseUiDump(''), { error: 'EMPTY' });
  assert.deepEqual(parseUiDump('qualquer outra coisa'), { error: 'EMPTY' });
});

test('o texto que o adb imprime depois do XML não atrapalha', () => {
  const { nodes } = parseUiDump(fixture('webview.xml'));
  assert.equal(nodes.length, 1);
});

test('o teclado do Android vira um nó com o lugar que o sistema diz, só enquanto está visível', async () => {
  const { keyboardNode } = await import('../../../../../../../src/contexts/devices/domain/screen/tree/sources/ui-dump.mjs');
  const shown = '        InsetsSource id=3 type=ime frame=[0,1517][1080,2400] visibleFrame=[0,1517][1080,2400] visible=true flags= insetsRoundedCornerFrame=false\n';
  assert.deepEqual(keyboardNode(shown).rect, { x: 0, y: 1517, w: 1080, h: 883 });
  assert.equal(keyboardNode(shown).role, 'keyboard');
  assert.equal(keyboardNode(shown.replace('visible=true', 'visible=false')), undefined, 'pedido mas não visível não cobre nada');
  assert.equal(keyboardNode(''), undefined);
});

test('diálogo do sistema é só permissão, instalador e gms; barra de status, configurações e launcher não', () => {
  const node = (pkg, text) => `<node text="${text}" class="android.widget.Button" package="${pkg}" clickable="true" enabled="true" bounds="[0,0][10,10]" displayed="true" />`;
  const { nodes } = parseUiDump(`<hierarchy rotation="0">${node('com.android.permissioncontroller', 'Permitir')}${node('com.android.settings', 'Wi-Fi')}${node('com.android.launcher3', 'Chrome')}${node('com.android.systemui', 'Configurações rápidas')}</hierarchy>`);
  assert.deepEqual(nodes.map(item => [item.state.system, item.state.dialog]), [[true, true], [true, undefined], [true, undefined], [true, undefined]]);
});
