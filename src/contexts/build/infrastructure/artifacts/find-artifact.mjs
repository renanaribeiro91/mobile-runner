import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { DERIVED_DATA } from '../native/projects/xcode-project.constants.mjs';
import { KINDS, SKIP } from './collect.constants.mjs';

// Walks the build outputs only (bounded depth); never follows symlinks out of the workspace.
async function walk(dir, kinds, depth, found) {
  if (depth < 0) return;
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (entry.isSymbolicLink() || SKIP.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    const ext = path.extname(entry.name);
    if (kinds.includes(ext) && (entry.isFile() || (ext === '.app' && entry.isDirectory() && /-iphone(?:simulator|os)$/.test(path.basename(dir))))) {
      found.push({ file: full, ext, mtimeMs: (await stat(full)).mtimeMs });
    } else if (entry.isDirectory() && ext !== '.app') await walk(full, kinds, depth - 1, found);
  }
}

/** Gradle writes `output-metadata.json` beside each APK, naming the variant (and application id) it was built for. */
const builtVariantOf = async file => {
  try { return JSON.parse(await readFile(path.join(path.dirname(file), 'output-metadata.json'), 'utf8')).variantName; } catch { return undefined; }
};

/** Newest artifact produced at or after `since` (this run), never a stale file from the checkout. With `variant` (the Gradle variant the Runner compiled, e.g. `brandDebug`), the APK Gradle recorded for that variant comes before any other, newer or not. */
export async function findArtifact(work, platform, { since = 0, prefer, variant } = {}) {
  const found = [];
  for (const base of platform === 'android' ? ['android'] : ['ios', DERIVED_DATA]) await walk(path.join(work, base), KINDS[platform], 12, found);
  const fresh = found.filter(item => item.mtimeMs >= since - 1000);
  if (variant) for (const item of fresh) item.built = item.ext === '.apk' && await builtVariantOf(item.file) === variant;
  fresh.sort((a, b) => Number(b.built ?? 0) - Number(a.built ?? 0) || (prefer && a.ext === prefer ? -1 : 0) - (prefer && b.ext === prefer ? -1 : 0) || b.mtimeMs - a.mtimeMs);
  requireCondition(fresh.length, 'ARTIFACT_NOT_FOUND');
  return fresh[0];
}
