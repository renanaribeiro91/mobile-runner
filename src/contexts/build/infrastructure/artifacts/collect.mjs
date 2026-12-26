import { cp, rm } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { fileHash } from '../../../../shared/files/content/file-hash.mjs';
import { ownedPath, privateDirectory, writePrivate } from '../../../../shared/files/paths/owned-paths.mjs';
import { findArtifact } from './find-artifact.mjs';
import { treeHash, artifactDigest, appIdOf, signatureOf } from './artifact-identity.mjs';

// Xcode names the bundle after the product name, which may contain spaces ("My App.app").
export const safeArtifactName = name => /^[\w.@+-](?:[\w.@+ -]{0,198}[\w.@+-])?$/.test(name);

/**
 * Copies the run's artifact out of the (disposable) workspace into
 * <dataDir>/artifacts/<sessionId>/ and writes a receipt binding it to the commit and plan.
 */
export async function collectArtifact({ root, sessionId, work, platform, since, prefer, variant, provenance }) {
  const artifact = await findArtifact(work, platform, { since, prefer, variant });
  const name = path.basename(artifact.file);
  requireCondition(safeArtifactName(name), 'ARTIFACT_NOT_FOUND');
  await privateDirectory(root, `artifacts/${sessionId}`);
  const destination = await ownedPath(root, `artifacts/${sessionId}/${name}`);
  // A session rebuilds when the Mac's address changes: the new build replaces the one it collected before.
  await rm(destination, { recursive: true, force: true });
  await cp(artifact.file, destination, { recursive: true, errorOnExist: true, force: false });
  const [digest, sourceDigest] = await Promise.all([artifactDigest(destination, artifact.ext.slice(1)),
    artifact.ext === '.app' ? treeHash(artifact.file).then(tree => tree.sha256) : fileHash(artifact.file)]);
  if (sourceDigest !== digest.sha256) throw new RunnerError('NATIVE_ARTIFACT_MISMATCH');
  const receipt = { schemaVersion: 1, sessionId, platform, file: destination, kind: artifact.ext.slice(1), ...digest,
    appId: await appIdOf(destination, artifact.ext, artifact.file), signature: await signatureOf(destination, artifact.ext),
    builtAt: new Date(artifact.mtimeMs).toISOString(), ...provenance };
  await rm(await ownedPath(root, `artifacts/${sessionId}/receipt.json`), { force: true });
  await writePrivate(root, `artifacts/${sessionId}/receipt.json`, JSON.stringify(receipt, null, 2));
  return receipt;
}
