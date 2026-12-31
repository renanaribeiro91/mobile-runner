import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createCopyFit } from '../../../../../../src/contexts/build/infrastructure/native/projects/fit-copy.mjs';
import { nativeInputsDigest } from '../../../../../../src/contexts/build/infrastructure/artifacts/native-inputs.mjs';

const MAIN = 'android/app/src/main/';

async function copy(t) {
  const work = await mkdtemp(path.join(tmpdir(), 'mr-copia-')), notes = [];
  t.after(() => rm(work, { recursive: true, force: true }));
  await mkdir(path.join(work, MAIN), { recursive: true });
  await writeFile(path.join(work, `${MAIN}AndroidManifest.xml`), '<manifest><application /></manifest>');
  await writeFile(path.join(work, 'package.json'), '{}');
  return { work, notes, fit: roots => createCopyFit({ work, platform: 'android', roots: () => roots, tell: (...note) => notes.push(note) }),
    digest: async () => (await nativeInputsDigest({ work, platform: 'android', live: true, version: '1', steps: null, env: {}, toolchain: async () => 'x' })).digest };
}

test('o app guardado sem a confiança do computador não é reaproveitado, e o mesmo certificado reaproveita', async t => {
  const { notes, fit, digest } = await copy(t), before = await digest();
  const run = fit('EMPRESA\n');
  await run();
  const after = await digest();
  await run();
  assert.notEqual(after, before);
  assert.equal(await digest(), after);
  assert.deepEqual(notes.map(([severity, code]) => [severity, code]), [['info', 'ANDROID_TRUST_SHARED']]);
  await fit('OUTRA EMPRESA\n')();
  assert.notEqual(await digest(), after);
});

test('computador que não confia em nada além das autoridades públicas deixa a cópia como está', async t => {
  const { work, notes, fit } = await copy(t);
  await fit('')();
  assert.equal(await readFile(path.join(work, `${MAIN}AndroidManifest.xml`), 'utf8'), '<manifest><application /></manifest>');
  assert.deepEqual(notes, []);
});
