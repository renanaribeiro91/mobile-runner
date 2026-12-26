import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { killTree } from '../../../../src/shared/process/termination/kill-tree.mjs';

test('encerra somente a árvore do processo criado', { timeout: 8000 }, async t => {
  const source = "const c=require('node:child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'}); console.log(c.pid); setInterval(()=>{},1000)";
  const child = spawn(process.execPath, ['-e', source], { detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'ignore'] });
  t.after(() => { try { child.kill('SIGKILL'); } catch {} });
  const [data] = await once(child.stdout, 'data'); const grandchild = Number(String(data).trim());
  assert(Number.isSafeInteger(grandchild) && grandchild > 1);
  const closed = once(child, 'close'); await killTree(child.pid); await closed;
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.throws(() => process.kill(grandchild, 0), { code: 'ESRCH' });
});
