import test from 'node:test';
import assert from 'node:assert/strict';
import { bootWarning, consoleCause } from '../../src/domain/boot-failure.mjs';

test('plugin nativo que o app instalado não tem vira um aviso com a ação, uma vez por plugin', () => {
  const seen = new Set();
  const line = { severity: 'error', message: '"FirebaseRemoteConfig" plugin is not implemented on ios' };
  const first = bootWarning(line, seen);
  assert.equal(first.code, 'APP_NATIVE_PLUGIN_MISSING');
  assert.match(first.message, /FirebaseRemoteConfig[\s\S]*ios[\s\S]*recompilar/);
  assert.equal(bootWarning(line, seen), null);
  assert.equal(bootWarning({ severity: 'error', message: '"Camera" plugin is not implemented on ios' }, seen).code, 'APP_NATIVE_PLUGIN_MISSING');
});

test('erro de console durante o boot não afirma que o boot falhou: só o plugin ausente, que a própria mensagem diz, vira aviso', () => {
  const stack = { severity: 'error', message: '@http://127.0.0.1:14200/node_modules_lib.js:135273:12\nZoneAwarePromise@http://127.0.0.1:14200/polyfills.js:6015:31\n@http://127.0.0.1:14200/src_bootstrap_ts.js:66810:53' };
  assert.equal(bootWarning(stack, new Set()), null, 'o nome do arquivo bootstrap não é erro de bootstrap');
  assert.equal(bootWarning({ severity: 'error', message: '[bootstrap.ts] erro ao iniciar aplicação TypeError: x' }, new Set()), null);
  assert.equal(bootWarning({ severity: 'error', message: 'TypeError: outra coisa' }, new Set()), null);
});

test('a causa do erro de console traz a primeira linha e o arquivo:linha do script do projeto, nunca do Runner', () => {
  const log = { message: 'TypeError: x is not a function\n@http://127.0.0.1:14200/__runner/observe.js:28:28\nrun@http://127.0.0.1:14200/src_bootstrap_ts.js:66810:53' };
  assert.equal(consoleCause(log), 'TypeError: x is not a function (src_bootstrap_ts.js:66810)');
  assert.equal(consoleCause({ message: '@http://127.0.0.1:14200/lib.js:135273:12\nZoneAwarePromise@http://127.0.0.1:14200/polyfills.js:6015:31' }), 'ZoneAwarePromise@http://127.0.0.1:14200/polyfills.js:6015:31 (lib.js:135273)');
  assert.equal(consoleCause({ message: 'falhou' }), 'falhou');
});
