import { lstat, readFile } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { fileHash } from '../../../../shared/files/content/file-hash.mjs';
import { ownedPath } from '../../../../shared/files/paths/owned-paths.mjs';
import { DIGEST } from '../../../../shared/domain/values/state/digests.constants.mjs';
import { treeHash } from './artifact-identity.mjs';

export async function readReceipt(root, sessionId) {
  requireCondition(typeof sessionId === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,90}$/.test(sessionId), 'ARTIFACT_RECEIPT_INVALID');
  let receipt;
  try {
    receipt = JSON.parse(await readFile(await ownedPath(root, `artifacts/${sessionId}/receipt.json`, { existing: true }), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') throw new RunnerError('ARTIFACT_NOT_FOUND');
    if (error instanceof SyntaxError) throw new RunnerError('ARTIFACT_RECEIPT_INVALID');
    throw error;
  }
  requireCondition(receipt?.schemaVersion === 1 && receipt.sessionId === sessionId &&
    ['apk', 'aab', 'app', 'ipa'].includes(receipt.kind) && typeof receipt.file === 'string' &&
    path.isAbsolute(receipt.file) && DIGEST.test(receipt.sha256) &&
    Number.isSafeInteger(receipt.bytes) && receipt.bytes >= 0, 'ARTIFACT_RECEIPT_INVALID');
  const directory = await ownedPath(root, `artifacts/${sessionId}`, { existing: true });
  // Receipt contents are mutable local data: never send an arbitrary path to Electron/Finder.
  requireCondition(path.dirname(receipt.file) === directory && path.extname(receipt.file) === `.${receipt.kind}`, 'ARTIFACT_RECEIPT_INVALID');
  let file, info;
  try {
    file = await ownedPath(directory, path.basename(receipt.file), { existing: true });
    info = await lstat(file);
  } catch (error) {
    if (error.code === 'ENOENT') throw new RunnerError('ARTIFACT_NOT_FOUND');
    throw error;
  }
  requireCondition(receipt.kind === 'app' ? info.isDirectory() : info.isFile(), 'ARTIFACT_RECEIPT_INVALID');
  const actual = receipt.kind === 'app' ? await treeHash(file) : { sha256: await fileHash(file), bytes: info.size };
  requireCondition(actual.sha256 === receipt.sha256 && actual.bytes === receipt.bytes, 'ARTIFACT_TAMPERED');
  return receipt;
}
