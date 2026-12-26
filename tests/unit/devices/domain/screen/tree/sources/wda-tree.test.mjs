import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseWdaSource, toPoints, isSystemApp } from '../../../../../../../src/contexts/devices/domain/screen/tree/sources/wda-tree.mjs';
import { flatten } from '../../../../../../../src/contexts/devices/domain/screen/tree/nodes/nodes.mjs';
import { pruneTree } from '../../../../../../../src/contexts/devices/domain/screen/tree/pruning/prune.mjs';
import { compactText } from '../../../../../../../src/contexts/devices/domain/screen/tree/nodes/text.mjs';

const fixture = name => JSON.parse(readFileSync(new URL(`../../../../../../fixtures/wda/${name}`, import.meta.url), 'utf8'));
const settings = fixture('screens/source-settings.json').value;
const safari = fixture('screens/source-safari-typing.json').value;
const screen = fixture('screens/screen.json').value;
const find = (nodes, predicate) => flatten(nodes).find(predicate);

test('o fixture é do WDA real do Simulador: 402x874 pontos a escala 3 = 1206x2622 pixels, o tamanho da captura do simctl', () => {
  assert.deepEqual(screen.screenSize, { width: 402, height: 874 });
  const { screen: parsed } = parseWdaSource(settings, { scale: screen.scale });
  assert.deepEqual(parsed, { w: 1206, h: 2622, scale: 3, orientation: 'portrait' });
});

test('retângulos saem em pixels (pontos x escala) e o papel, o nome e as ações vêm do tipo e do rótulo', () => {
  const { nodes } = parseWdaSource(settings, { scale: 3 });
  const geral = find(nodes, node => node.role === 'button' && node.name === 'Geral');
  assert.deepEqual(geral.rect, { x: 48, y: 1194, w: 1110, h: 159 });
  assert.deepEqual(geral.actions, ['tap']);
  assert.equal(geral.id, 'com.apple.settings.general', 'o identificador de acessibilidade vira id, para o ref não mudar se o rótulo mudar de idioma');
  const title = find(nodes, node => node.role === 'text' && node.name === 'Ajustes');
  assert.equal(title.value, undefined, 'valor igual ao nome não repete');
  assert.equal(find(nodes, node => node.role === 'list').state.scrollable, true);
});

test('o que está rolado para fora da tela só entra com scope all', () => {
  const inView = flatten(parseWdaSource(settings, { scale: 3 }).nodes);
  const all = flatten(parseWdaSource(settings, { scale: 3, scope: 'all' }).nodes);
  const below = all.filter(node => node.rect.y >= 2622);
  assert.ok(below.length > 0, 'a lista de Ajustes tem itens abaixo da dobra');
  assert.equal(inView.filter(node => node.rect.y >= 2622).length, 0);
});

test('interruptor com valor 1 está marcado; botão desativado fica marcado; o teclado vira um nó só, sem as 36 teclas', () => {
  const typed = parseWdaSource(safari, { scale: 3 });
  const keyboard = find(typed.nodes, node => node.role === 'keyboard');
  assert.equal(keyboard.name, 'Teclado');
  assert.deepEqual(keyboard.children, []);
  assert.ok(!flatten(typed.nodes).some(node => node.cls === 'Key'));
  const field = find(typed.nodes, node => node.role === 'textbox');
  assert.equal(field.value, 'Olá ação 日本 😀 test', 'o texto digitado com acento, ideograma e emoji volta inteiro');
  assert.deepEqual(field.actions, ['tap', 'type']);
  assert.equal(find(typed.nodes, node => node.name === 'Busca por Voz').state.disabled, true);
  const toggles = { rect: { x: 0, y: 0, width: 402, height: 874 }, children: [
    { type: 'Switch', label: 'Wi-Fi', value: '1', traits: 'ToggleButton, Button', isEnabled: '1', rect: { x: 10, y: 100, width: 300, height: 30 } },
    { type: 'Switch', label: 'Bluetooth', value: '0', traits: 'ToggleButton, Button', isEnabled: '1', rect: { x: 10, y: 200, width: 300, height: 30 } }] };
  const [on, off] = parseWdaSource(toggles, { scale: 3 }).nodes;
  assert.deepEqual([on.state.checked, off.state.checked, on.value], [true, undefined, undefined]);
});

test('campo de senha na tela do sistema é marcado seguro e de sistema; no app só seguro; o valor nunca sai', () => {
  const tree = { rect: { x: 0, y: 0, width: 402, height: 874 }, children: [{ type: 'SecureTextField', name: 'Senha', label: 'Senha', value: 'segredo', rect: { x: 10, y: 100, width: 300, height: 40 }, isEnabled: '1', isFocused: '0' }] };
  const inApp = find(parseWdaSource(tree, { scale: 3, bundleId: 'com.example.app' }).nodes, node => node.role === 'textbox');
  assert.deepEqual(inApp.state, { secure: true });
  const onLock = find(parseWdaSource(tree, { scale: 3, bundleId: 'com.apple.springboard' }).nodes, node => node.role === 'textbox');
  assert.deepEqual(onLock.state, { secure: true, system: true });
  assert.equal(isSystemApp('com.apple.springboard'), true);
  assert.equal(isSystemApp('com.apple.mobilesafari'), false);
  const shown = find(pruneTree(parseWdaSource(tree, { scale: 3 }).nodes).nodes, node => node.role === 'textbox');
  assert.equal(shown.value, undefined);
});

test('girado, o WDA descreve a tela já em paisagem e o cabeçalho diz a orientação', () => {
  const rotated = { rect: { x: 0, y: 0, width: 874, height: 402 }, children: [] };
  assert.deepEqual(parseWdaSource(rotated, { scale: 3 }).screen, { w: 2622, h: 1206, scale: 3, orientation: 'landscape' });
});

test('pixels viram pontos pela escala, com duas casas', () => {
  assert.equal(toPoints(1206, 3), 402);
  assert.equal(toPoints(100, 3), 33.33);
  assert.equal(toPoints(100, 2), 50);
});

test('o texto compacto da tela de Ajustes mostra nome, posição em pixels e origem', () => {
  const { nodes, screen: size } = parseWdaSource(settings, { scale: 3 });
  const text = compactText(pruneTree(nodes).nodes.map(node => node), `obs · ${size.w}x${size.h}`);
  assert.match(text, /button "Geral" 48,1194 1110x159 native/);
});
