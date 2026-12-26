import test from 'node:test';
import assert from 'node:assert/strict';
import { refreshToolSearchDirs, registryPathDirs, toolSearchDirs, windowsToolDirs } from '../../../../../../src/contexts/toolchain/infrastructure/environment/tools/tool-search.mjs';

test('Windows: as pastas padrão de Git, Node, Java e platform-tools entram na busca; fora do Windows nada muda', () => {
  const env = { ProgramFiles: 'C:\\Program Files', LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local' };
  const list = folder => folder.endsWith('Eclipse Adoptium') ? ['jdk-17.0.9.9-hotspot', 'jdk-21.0.2.13-hotspot', 'readme.txt'] : [];
  const dirs = windowsToolDirs(env, 'win32', list);
  assert.ok(dirs.some(dir => /Git[\\/]cmd$/.test(dir)) && dirs.some(dir => /nodejs$/.test(dir)) && dirs.some(dir => /platform-tools$/.test(dir)));
  assert.match(dirs.find(dir => /jdk-/.test(dir)), /jdk-21.*bin$/, 'o JDK mais novo primeiro');
  assert.deepEqual(windowsToolDirs(env, 'linux', list), []);
});

test('Windows: o PATH do registro (máquina e usuário) é relido, com %VAR% expandido', async () => {
  const output = '\r\nHKEY_CURRENT_USER\\Environment\r\n    Path    REG_EXPAND_SZ    %USERPROFILE%\\bin;C:\\Tools\r\n';
  assert.deepEqual(registryPathDirs(output, { USERPROFILE: 'C:\\Users\\a' }), ['C:\\Users\\a\\bin', 'C:\\Tools']);
  let calls = 0;
  await refreshToolSearchDirs({ platform: 'win32', env: {}, read: async () => { calls += 1; return '    Path    REG_SZ    C:\\Novo\\bin'; } });
  assert.equal(calls, 2);
  assert.ok(toolSearchDirs().includes('C:\\Novo\\bin'));
  await refreshToolSearchDirs({ platform: 'win32', env: {}, read: async () => { throw new Error('sem reg'); } });
  assert.ok(!toolSearchDirs().includes('C:\\Novo\\bin'));
});
