import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, chmod, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { resolveBinary } from '../../src/infrastructure/process/resolve-binary.mjs';

test('resolve executáveis por diretório e informa ausência', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'runner-binary-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const executable = path.join(dir, 'example');
  await writeFile(executable, '');
  await chmod(executable, 0o755);
  assert.equal(await resolveBinary('example', { extraDirs: [dir], env: { PATH: '' } }), executable);
  const windowsExecutable = path.join(dir, 'example.EXE');
  await writeFile(windowsExecutable, '');
  assert.equal(await resolveBinary('example', { extraDirs: [dir], env: { PATH: '', PATHEXT: '.EXE' }, platform: 'win32' }), windowsExecutable);
  await assert.rejects(resolveBinary('missing', { env: { PATH: '' } }), { code: 'BINARY_NOT_FOUND', details: { name: 'missing' } });
});
