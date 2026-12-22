import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../helpers.mjs';
import { copySnapshot } from '../../src/contexts/source/infrastructure/snapshot.mjs';

test('snapshot accepts project identifiers and rejects unsafe names', async t => {
  const base = await fixture(t);
  const source = path.join(base, 'source');
  const sessionRoot = path.join(base, 'session');
  await mkdir(source); await mkdir(sessionRoot);
  await writeFile(path.join(source, 'file'), 'content');
  const result = await copySnapshot({ source, sessionRoot, name: 'example.app-dependencies', quotaBytes: 1024, reserveBytes: 0, cow: false });
  assert.equal(await readFile(path.join(result.destination, 'file'), 'utf8'), 'content');
  for (const name of ['../escape', 'a/b', '', '.hidden']) {
    await assert.rejects(copySnapshot({ source, sessionRoot, name, quotaBytes: 1024 }), { code: 'SNAPSHOT_NAME_INVALID' });
  }
});
