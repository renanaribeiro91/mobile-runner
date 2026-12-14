import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { reduxHookScript } from '../../src/infrastructure/inspector/redux-hook.mjs';

test('Store mostra a ação real: o envelope PERFORM_ACTION do NgRx é aberto como no Redux DevTools', () => {
  const window = {};
  vm.runInNewContext(reduxHookScript, { window });
  const link = window.__REDUX_DEVTOOLS_EXTENSION__.connect({ name: 'app' });
  link.init({ auth: null });
  link.send({ type: 'PERFORM_ACTION', action: { type: '[Auth] Login Success', user: 'ana' }, timestamp: 1 }, { auth: 'ana' });
  link.send({ type: '[Cart] Add' }, { cart: 1 });
  const types = JSON.parse(JSON.stringify(window.__runnerStore.actions(0))).filter(entry => entry.type === 'ACTION').map(entry => entry.action.type);
  assert.deepEqual(types, ['[Auth] Login Success', '[Cart] Add']);
});
