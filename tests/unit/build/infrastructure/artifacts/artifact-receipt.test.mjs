import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../support/core/helpers.mjs';
import { collectArtifact } from '../../../../../src/contexts/build/infrastructure/artifacts/collect.mjs';
import { readReceipt } from '../../../../../src/contexts/build/infrastructure/artifacts/artifact-receipt.mjs';

async function setup(t) {
  const root = await fixture(t), id = 'receipt-session';
  const directory = path.join(root, 'artifacts', id);
  await mkdir(directory, { recursive: true });
  const file = path.join(directory, 'app-debug.apk');
  const content = Buffer.from('synthetic-package-content');
  await writeFile(file, content);
  const receipt = { schemaVersion: 1, sessionId: id, kind: 'apk', file, bytes: content.length,
    sha256: createHash('sha256').update(content).digest('hex') };
  const save = () => writeFile(path.join(directory, 'receipt.json'), JSON.stringify(receipt));
  await save();
  return { root, id, directory, file, receipt, save };
}

test('artefato só é exposto quando bytes e SHA256 conferem com o recibo da sessão', async t => {
  const { root, id, receipt } = await setup(t);
  assert.deepEqual(await readReceipt(root, id), receipt);
});

test('recibo forjado não revela caminho fora da sessão e nem aceita identidade divergente', async t => {
  const data = await setup(t);
  data.receipt.file = path.join(data.root, 'outside.apk');
  await data.save();
  await assert.rejects(readReceipt(data.root, data.id), { code: 'ARTIFACT_RECEIPT_INVALID' });
  data.receipt.file = data.file;
  data.receipt.sessionId = 'other';
  await data.save();
  await assert.rejects(readReceipt(data.root, data.id), { code: 'ARTIFACT_RECEIPT_INVALID' });
  await assert.rejects(readReceipt(data.root, '../outside'), { code: 'ARTIFACT_RECEIPT_INVALID' });
});

test('alteração ou remoção do output nunca reutiliza metadados antigos como prova', async t => {
  const { root, id, file } = await setup(t);
  await writeFile(file, 'modified-package-content');
  await assert.rejects(readReceipt(root, id), { code: 'ARTIFACT_TAMPERED' });
  await rm(file);
  await assert.rejects(readReceipt(root, id), { code: 'ARTIFACT_NOT_FOUND' });
});

test('recibo inválido e link de output são recusados antes de expor o arquivo', async t => {
  const data = await setup(t);
  await writeFile(path.join(data.directory, 'receipt.json'), '{broken');
  await assert.rejects(readReceipt(data.root, data.id), { code: 'ARTIFACT_RECEIPT_INVALID' });
  await data.save();
  await rm(data.file);
  const outside = path.join(data.root, 'outside.apk');
  await writeFile(outside, 'outside');
  await symlink(outside, data.file);
  await assert.rejects(readReceipt(data.root, data.id), { code: 'PATH_ESCAPE' });
});

test('a sessão que recompila (o endereço do Mac mudou) recolhe o artefato novo no lugar do anterior', async t => {
  const root = await fixture(t), work = path.join(root, 'work');
  await mkdir(path.join(work, 'android'), { recursive: true });
  const collect = content => writeFile(path.join(work, 'android', 'app-debug.apk'), content).then(() => collectArtifact({ root, sessionId: 'rebuild-session', work, platform: 'android', since: 0, prefer: '.apk', provenance: {} }));
  const first = await collect('primeira');
  const second = await collect('segunda');
  assert.notEqual(second.sha256, first.sha256);
  assert.equal(second.file, first.file);
  assert.equal((await readReceipt(root, 'rebuild-session')).sha256, second.sha256);
});
