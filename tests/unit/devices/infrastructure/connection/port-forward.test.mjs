import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import net from 'node:net';

const MODULE = new URL('../../../../../src/contexts/devices/infrastructure/connection/port-forward.mjs', import.meta.url).href;

test('uma conexão aberta com o aparelho não impede o processo de terminar', { timeout: 10000 }, async t => {
  const phone = net.createServer(socket => socket.on('error', () => {})).listen(0, '127.0.0.1');
  await once(phone, 'listening');
  const script = `import net from 'node:net'; import { createPortForward } from ${JSON.stringify(MODULE)};
    const { port } = await createPortForward({ open: async () => net.connect(${phone.address().port}, '127.0.0.1') });
    console.log(port); setTimeout(() => {}, 500);`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => { child.kill('SIGKILL'); phone.close(); });
  const [port] = await once(child.stdout, 'data');
  const adb = net.connect(Number(port), '127.0.0.1').on('error', () => {});
  t.after(() => adb.destroy());
  await once(phone, 'connection');
  const ended = await Promise.race([once(child, 'exit').then(() => true), new Promise(resolve => setTimeout(resolve, 3000, false))]);
  assert.equal(ended, true);
});
