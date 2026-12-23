// @ts-check
import path from 'node:path';
import { sizeOf } from '../../../shared/files/disk-size.mjs';
import { ownedPath } from '../../../shared/files/owned-paths.mjs';
import { readFile, readdir, removeTree, rm } from '../../../shared/files/raw-fs.mjs';

// Receipts and screenshots are evidence and stay; only binaries no longer wanted go.
const ARTIFACT_EVIDENCE = new Set(['receipt.json', 'screen.png']);

const readJson = async file => JSON.parse(await readFile(file, 'utf8').catch(() => 'null'));

/** Keeps the newest binary per project and platform, every binary a build reuse still points at and the one of every session still running; with a cutoff, younger binaries stay too. */
export async function pruneArtifacts(root, result, cutoff = null, dryRun = false, running = new Set()) {
  const artifacts = path.join(root, 'artifacts'), cache = path.join(root, 'build-cache');
  const receipts = [];
  for (const session of await readdir(artifacts).catch(() => [])) {
    const receipt = await readJson(path.join(artifacts, session, 'receipt.json'));
    if (receipt?.file) receipts.push({ session, receipt });
  }
  const newest = new Map();
  for (const item of receipts) {
    const key = `${item.receipt.repositoryId}:${item.receipt.platform}`;
    if (!newest.has(key) || newest.get(key).receipt.builtAt < item.receipt.builtAt) newest.set(key, item);
  }
  const keep = new Set([...newest.values()]);
  // Reuse records of older binaries go first; otherwise every binary would stay pinned by its own record.
  const newestFiles = new Set([...keep].map(item => item.receipt.file)), reused = new Set();
  for (const name of await readdir(cache).catch(() => [])) {
    const file = (await readJson(path.join(cache, name)))?.receipt?.file;
    if (newestFiles.has(file)) reused.add(file);
    else if (!dryRun) await rm(await ownedPath(cache, name, { existing: true }), { force: true });
  }
  for (const item of receipts) {
    if (keep.has(item) || running.has(item.session) || reused.has(item.receipt.file) || (cutoff !== null && Date.parse(item.receipt.builtAt) >= cutoff)) continue;
    const directory = await ownedPath(root, `artifacts/${item.session}`, { existing: true });
    let freed = 0;
    for (const name of await readdir(directory)) {
      if (ARTIFACT_EVIDENCE.has(name)) continue;
      freed += await sizeOf(path.join(directory, name));
      if (!dryRun) await removeTree(await ownedPath(directory, name, { existing: true }));
    }
    if (freed) { result.bytesFreed += freed; result.artifactBytes += freed; result.artifactsPruned++; }
  }
}
