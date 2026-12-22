import test from 'node:test';
import assert from 'node:assert/strict';
import { stopPortOwner } from '../../src/contexts/sessions/application/port-conflict.mjs';

test('stopPortOwner sends SIGTERM only while the pid still owns the port', async () => {
  const kills = [];
  const kill = (pid, signal) => { kills.push([pid, signal]); };
  assert.deepEqual(await stopPortOwner(4200, 777, { ownerOf: async () => ({ pid: 777, pgid: 700, name: 'node' }), kill }), { port: 4200, pid: 777 });
  assert.deepEqual(kills, [[777, 'SIGTERM']]);
  for (const ownerOf of [async () => ({ pid: 888, pgid: 888, name: 'node' }), async () => null]) {
    await assert.rejects(stopPortOwner(4200, 777, { ownerOf, kill }), { code: 'PORT_OWNER_CHANGED' });
  }
  await assert.rejects(stopPortOwner(4200, process.pid, { ownerOf: async () => ({ pid: process.pid, pgid: 1, name: 'node' }), kill }), { code: 'PORT_OWNER_CHANGED' });
  assert.equal(kills.length, 1);
  await assert.rejects(stopPortOwner(4200, 777, { ownerOf: async () => ({ pid: 777, pgid: 1, name: 'node' }), kill: () => { throw new Error('EPERM'); } }), { code: 'PROCESS_STOP_FAILED' });
});
