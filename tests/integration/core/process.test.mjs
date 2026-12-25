import test from 'node:test';
import assert from 'node:assert/strict';
import { reserveLoopbackPort } from '../../../src/shared/process/ports/ports.mjs';

test('port reservations remain distinct and release is idempotent', async t => {
  let a;
  try { a = await reserveLoopbackPort(); }
  catch (error) { if (['EPERM', 'EACCES'].includes(error.code)) { t.skip('Sandbox denies loopback binding'); return; } throw error; }
  const b = await reserveLoopbackPort(); t.after(() => b.release()); t.after(() => a.release());
  assert.notEqual(a.port, b.port); await a.release(); await a.release();
});
test('preferred port is reserved and an occupied port selects the next available port', async t => {
  const first = await reserveLoopbackPort();
  t.after(() => first.release());
  if (first.port === 65535) { t.skip('No following port exists'); return; }
  const next = await reserveLoopbackPort(first.port);
  t.after(() => next.release());
  assert.ok(next.port > first.port && next.port <= Math.min(65535, first.port + 20));
  await first.release();
  const preferred = await reserveLoopbackPort(first.port);
  t.after(() => preferred.release());
  assert.equal(preferred.port, first.port);
});
