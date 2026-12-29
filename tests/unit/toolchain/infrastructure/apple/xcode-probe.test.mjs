import test from 'node:test';
import assert from 'node:assert/strict';
import { probeXcode } from '../../../../../src/contexts/toolchain/infrastructure/apple/xcode.mjs';
import { detectXcode } from '../../../../../src/contexts/prerequisites/application/tools/check-xcode.mjs';

const found = async () => '/usr/bin/xcodebuild';
const failing = stderr => async () => { throw Object.assign(new Error('falhou'), { stderr }); };
const shortcut = "xcode-select: error: tool 'xcodebuild' requires Xcode, but active developer directory '/Library/Developer/CommandLineTools' is a command line tools instance";

test('Xcode: pronto, termos pendentes, instalado e não selecionado, ou ausente, conforme o que o xcodebuild responde', async () => {
  assert.deepEqual(await probeXcode({ resolve: found, exec: async () => ({ stdout: 'Xcode 16.2\nBuild version 16C5032a\n' }), apps: async () => [] }), { ok: true, version: '16.2' });
  assert.deepEqual(await probeXcode({ resolve: found, exec: failing('You have not agreed to the Xcode license agreements.'), apps: async () => ['Xcode.app'] }), { ok: false, reason: 'LICENSE' });
  assert.deepEqual(await probeXcode({ resolve: found, exec: failing(shortcut), apps: async () => ['Safari.app', 'Xcode-16.app'] }), { ok: false, reason: 'NOT_SELECTED' });
  assert.deepEqual(await probeXcode({ resolve: found, exec: failing(shortcut), apps: async () => ['Safari.app'] }), { ok: false, reason: 'MISSING' });
  assert.deepEqual(await probeXcode({ resolve: async () => { throw new Error('sem binário'); }, apps: async () => [] }), { ok: false, reason: 'MISSING' });
});

test('Xcode recém-atualizado diz a versão, mas os termos novos ainda não foram aceitos: ele não está pronto', async () => {
  const asked = [];
  const exec = async (_file, args) => { asked.push(args.join(' ')); if (args[0] === '-version') return { stdout: 'Xcode 27.3\n' }; throw Object.assign(new Error('falhou'), { stderr: 'You have not agreed to the Xcode license agreements.' }); };
  assert.deepEqual(await probeXcode({ resolve: found, exec, apps: async () => ['Xcode.app'] }), { ok: false, reason: 'LICENSE' });
  assert.deepEqual(asked, ['-version', '-license check']);
  const other = async (_file, args) => { if (args[0] === '-version') return { stdout: 'Xcode 27.3\n' }; throw new Error('outra falha'); };
  assert.deepEqual(await probeXcode({ resolve: found, exec: other, apps: async () => [] }), { ok: true, version: '27.3' });
});

test('o doctor diz exatamente o que falta no Xcode', async () => {
  assert.equal((await detectXcode(async () => ({ ok: true, version: '16.2' }))).status, 'ok');
  assert.match((await detectXcode(async () => ({ ok: false, reason: 'LICENSE' }))).message, /aceitar os termos/);
  assert.match((await detectXcode(async () => ({ ok: false, reason: 'NOT_SELECTED' }))).message, /não está selecionado/);
  assert.match((await detectXcode(async () => ({ ok: false, reason: 'MISSING' }))).message, /App Store/);
});

test('o Xcode escolhido por DEVELOPER_DIR conta como selecionado: a pergunta leva o ambiente real', async () => {
  let seen;
  const result = await probeXcode({ env: { PATH: '/usr/bin', DEVELOPER_DIR: '/Applications/Xcode-16.app/Contents/Developer' }, resolve: found, apps: async () => ['Xcode-16.app'],
    exec: async (_file, _args, env) => { seen = env; return { stdout: 'Xcode 16.2\n' }; } });
  assert.equal(result.ok, true);
  assert.equal(seen.DEVELOPER_DIR, '/Applications/Xcode-16.app/Contents/Developer');
});

test('Xcode instalado e não selecionado funciona sem senha de administrador: o Runner aponta para ele só nos próprios programas', async () => {
  const env = { PATH: '/usr/bin' };
  const exec = async (_file, _args, given) => { if (given.DEVELOPER_DIR === '/Applications/Xcode.app/Contents/Developer') return { stdout: 'Xcode 26.1\n' }; throw Object.assign(new Error('falhou'), { stderr: shortcut }); };
  assert.deepEqual(await probeXcode({ env, resolve: found, exec, apps: async () => ['Xcode-beta.app', 'Xcode.app'], adopt: true }), { ok: true, version: '26.1' });
  assert.equal(env.DEVELOPER_DIR, '/Applications/Xcode.app/Contents/Developer');
});

test('Xcode antigo para um projeto é aviso com o nome do projeto; os outros não aparecem', async () => {
  const item = await detectXcode(async () => ({ ok: true, version: '16.4' }), { ios: [{ name: 'Loja', xcode: { xcode: 26 } }, { name: 'Caixa', xcode: { xcode: 16 } }, { name: 'Sem Capacitor', xcode: null }] });
  assert.equal(item.status, 'warn');
  assert.match(item.message, /Loja pede o 26/);
  assert.doesNotMatch(item.message, /Caixa|Sem Capacitor/);
});
