import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createSessionWindows } from '../../../../../electron/web-sessions/browser/session-windows.mjs';

function fixture() {
  const made = [];
  const windows = createSessionWindows({ create: (id, url) => {
    const window = Object.assign(new EventEmitter(), { id, url, destroyed: false, minimized: false, visible: true, focused: 0,
      isDestroyed() { return this.destroyed; }, isMinimized() { return this.minimized; }, isVisible() { return this.visible; },
      restore() { this.minimized = false; }, show() { this.visible = true; }, focus() { this.focused++; },
      destroy() { this.destroyed = true; this.emit('closed'); } });
    const browser = { window, close: () => { if (!window.destroyed) window.destroy(); } };
    made.push(browser);
    return browser;
  } });
  return { windows, made };
}

test('cada sessão tem uma janela: Abrir, Inspecionar e o agente reaproveitam e focam a que está aberta', () => {
  const { windows, made } = fixture();
  windows.show('a', 'http://127.0.0.1:4200/');
  windows.ensure('a', 'http://127.0.0.1:4200/');
  windows.show('a', 'http://127.0.0.1:4200/');
  assert.equal(made.length, 1);
  assert.equal(made[0].window.focused, 2);
});

test('clique duplo rápido não abre duas janelas e uma janela minimizada volta à frente', () => {
  const { windows, made } = fixture();
  windows.show('a', 'u'); windows.show('a', 'u');
  made[0].window.minimized = true; made[0].window.visible = false;
  windows.show('a', 'u');
  assert.equal(made.length, 1);
  assert.deepEqual([made[0].window.minimized, made[0].window.visible], [false, true]);
});

test('janela fechada pela pessoa some do registro e a próxima ação abre uma nova; duas sessões não se misturam', () => {
  const { windows, made } = fixture();
  windows.show('a', 'u1'); windows.show('b', 'u2');
  assert.deepEqual(windows.ids().sort(), ['a', 'b']);
  made[0].window.destroy();
  assert.equal(windows.get('a'), undefined);
  windows.show('a', 'u1');
  assert.equal(made.length, 3);
  assert.equal(windows.get('b'), made[1]);
});

test('parar a sessão fecha a janela e nada fica no registro', () => {
  const { windows, made } = fixture();
  windows.ensure('a', 'u');
  windows.close('a');
  assert.equal(made[0].window.destroyed, true);
  assert.deepEqual(windows.ids(), []);
  windows.close('a');
});
