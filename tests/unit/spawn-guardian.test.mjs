import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { once } from 'node:events';
import { chmod, readFile, writeFile } from 'node:fs/promises';
import { fixture } from '../helpers.mjs';
import { spawnGuardian } from '../../src/infrastructure/process/spawn-guardian.mjs';

test('o guardião roda no Node recebido, nunca no executável do próprio processo, e conversa por IPC', async t => {
  const root = await fixture(t), record = path.join(root, 'binary'), fakeNode = path.join(root, 'node');
  await writeFile(fakeNode, `#!/bin/sh\necho "$0" > ${record}\nexec ${process.execPath} "$@"\n`);
  await chmod(fakeNode, 0o755);
  const guardian = await spawnGuardian({ nodePath: fakeNode, cwd: root, env: { PATH: process.env.PATH ?? '' } });
  t.after(() => guardian.kill());
  const closed = once(guardian, 'close');
  const exited = new Promise(resolve => guardian.on('message', message => { if (message.type === 'exit') resolve(message); }));
  guardian.send({ type: 'start', file: process.execPath, args: ['-e', '0'], workspace: root, env: { PATH: process.env.PATH ?? '' } });
  const message = await exited;
  assert.equal(message.code, 0);
  assert.equal((await readFile(record, 'utf8')).trim(), fakeNode);
  await closed;
});
