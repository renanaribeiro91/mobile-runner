import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { portReleased } from '../../../../../src/shared/process/ports/port-wait.mjs';

test('a porta de um servidor que está fechando é esperada; a que continua ocupada responde que não', async () => {
  const server = net.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  assert.equal(await portReleased(port, { waitMs: 250 }), false);
  setTimeout(() => server.close(), 300);
  assert.equal(await portReleased(port, { waitMs: 5000 }), true);
});
