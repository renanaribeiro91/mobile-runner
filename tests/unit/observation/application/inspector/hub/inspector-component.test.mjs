import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createInspector } from '../../../../../../src/contexts/observation/application/inspector/hub/inspector.mjs';

function dom(element, extra = {}) {
  const sandbox = { document: { querySelectorAll: () => [element] }, getComputedStyle: () => ({ getPropertyValue: () => '' }), ...extra };
  const context = vm.createContext(Object.assign(sandbox, { window: sandbox }));
  const link = { command: async (method, { expression }) => ({ result: { value: vm.runInContext(expression, context) } }) };
  return createInspector({ hub: {}, linkOf: async () => ({ link, via: 'cdp' }), databasesOf: async () => undefined, openCopy: async () => ({}) });
}
const base = { tagName: 'BUTTON', id: '', classList: [], textContent: 'Entrar', getBoundingClientRect: () => ({ x: 0, y: 0, width: 1, height: 1 }) };
const read = (inspector, component) => inspector.dom({ sessionId: 's', selector: 'button', properties: [], component }).then(answer => answer.items[0].component && JSON.parse(JSON.stringify(answer.items[0].component)));

test('o elemento diz o componente que o desenha quando o framework expõe, e só quando pedido', async () => {
  const angular = dom(base, { ng: { getOwningComponent: () => ({ constructor: { name: 'LoginComponent' } }) } });
  assert.deepEqual(await read(angular, true), { framework: 'angular', name: 'LoginComponent' });
  assert.equal(await read(angular, false), undefined);
  const vue = dom({ ...base, __vueParentComponent: { type: { __name: 'LoginForm', __file: 'src/LoginForm.vue' } } });
  assert.deepEqual(await read(vue, true), { framework: 'vue', name: 'LoginForm', file: 'src/LoginForm.vue' });
  const react = dom({ ...base, __reactFiber$x: { type: 'button', return: { type: function Login() {}, _debugSource: { fileName: '/app/src/Login.tsx', lineNumber: 8 }, return: null } } });
  assert.deepEqual(await read(react, true), { framework: 'react', name: 'Login', file: '/app/src/Login.tsx', line: 8 });
  assert.equal(await read(dom(base), true), undefined);
});
