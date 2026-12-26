import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { once } from 'node:events';
import { chmod, readFile, writeFile } from 'node:fs/promises';
import { fixture } from '../../../../support/core/helpers.mjs';
import { spawnGuardian } from '../../../../../src/shared/process/termination/spawn-guardian.mjs';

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

test('parar encerra o processo mesmo quando a conferência de identidade falha (máquina carregada), e ninguém fica esperando', { skip: process.platform === 'win32' }, async t => {
  const cwd = await fixture(t);
  await writeFile(path.join(cwd, 'ps'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  const guardian = await spawnGuardian({ nodePath: process.execPath, cwd, env: { PATH: cwd } });
  t.after(() => guardian.kill('SIGKILL'));
  const closed = new Promise(resolve => guardian.once('close', resolve));
  const pid = await new Promise(resolve => { guardian.on('message', message => { if (message.type === 'started') resolve(message.pid); }); guardian.send({ type: 'start', file: process.execPath, args: ['-e', 'setInterval(() => {}, 1000)'], workspace: cwd, env: {} }); });
  t.after(() => { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } });
  await new Promise(resolve => setTimeout(resolve, 200));
  guardian.send({ type: 'stop' });
  const ended = await Promise.race([closed, new Promise(resolve => setTimeout(resolve, 8000, 'esperando'))]);
  assert.notEqual(ended, 'esperando');
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
});
