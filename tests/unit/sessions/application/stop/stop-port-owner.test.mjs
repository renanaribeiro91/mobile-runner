import test from 'node:test';
import assert from 'node:assert/strict';
import { stopPortOwner } from '../../../../../src/contexts/sessions/application/stop/port-conflict.mjs';

test('stopPortOwner sends SIGTERM only while the pid still owns the port', async () => {
  const kills = [];
  const kill = (pid, signal) => { kills.push([pid, signal]); };
  assert.deepEqual(await stopPortOwner(4200, 777, { ownerOf: async () => ({ pid: 777, name: 'node', starters: [700] }), kill }), { port: 4200, pid: 777 });
  assert.deepEqual(kills, [[777, 'SIGTERM']]);
  for (const ownerOf of [async () => ({ pid: 888, name: 'node', starters: [888] }), async () => null]) {
    await assert.rejects(stopPortOwner(4200, 777, { ownerOf, kill }), { code: 'PORT_OWNER_CHANGED' });
  }
  await assert.rejects(stopPortOwner(4200, process.pid, { ownerOf: async () => ({ pid: process.pid, name: 'node', starters: [1] }), kill }), { code: 'PORT_OWNER_CHANGED' });
  assert.equal(kills.length, 1);
  await assert.rejects(stopPortOwner(4200, 777, { ownerOf: async () => ({ pid: 777, name: 'node', starters: [1] }), kill: () => { throw new Error('EPERM'); } }), { code: 'PROCESS_STOP_FAILED' });
});
