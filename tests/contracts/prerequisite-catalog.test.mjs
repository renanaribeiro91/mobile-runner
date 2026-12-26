import test from 'node:test';
import assert from 'node:assert/strict';
import { doctorHost } from '../../src/contexts/prerequisites/application/checks/doctor.mjs';

test('doctor attaches a catalog link to every tool check on this host', async () => {
  const report = await doctorHost();
  for (const item of report.filter(check => !['disk', 'registry', 'corporate-ca'].includes(check.id))) assert.ok(item.prerequisite?.code, item.id);
});
