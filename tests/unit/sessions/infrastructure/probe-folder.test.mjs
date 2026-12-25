import test from 'node:test';
import assert from 'node:assert/strict';
import { probeFolder } from '../../../../src/contexts/sessions/infrastructure/session-processes.mjs';

const folder = '/dados/sessions/abc';
const answer = lines => ({ list: async () => lines });

test('processo com a pasta da sessão no argumento ou como pasta de trabalho está vivo; outro, não', async () => {
  assert.equal(await probeFolder(folder, answer(['node /dados/sessions/abc/workspace/node_modules/.bin/ng serve'])), 'ALIVE');
  assert.equal(await probeFolder(folder, answer(['/dados/sessions/abc/workspace/ios'])), 'ALIVE');
  assert.equal(await probeFolder(folder, answer(['C:\\dados\\sessions\\abc\\workspace\\node.exe'].map(line => line.replaceAll('C:\\dados', '/dados').replaceAll('\\', '/')))), 'ALIVE');
  assert.equal(await probeFolder(folder, answer(['node /dados/sessions/abcd/workspace/x', '/dados/sessions/abc-2/y', 'xcodebuild -scheme App'])), 'GONE');
});

test('quando as ferramentas do sistema não respondem, a resposta é desconhecida e nada é presumido', async () => {
  assert.equal(await probeFolder(folder, { list: async () => { throw new Error('lsof falhou'); } }), 'UNKNOWN');
});
