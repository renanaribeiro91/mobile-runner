import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const MANIFESTS = ['copiloto/.claude-plugin/plugin.json', 'copiloto/.claude-plugin/marketplace.json'];

/** The Runner's version in each plugin manifest (AD-2). Returns the files that differed; with `write` they are rewritten. */
export function syncCopiloto({ write = false, base = root } = {}) {
  const { version } = JSON.parse(readFileSync(path.join(base, 'package.json'), 'utf8'));
  const stale = [];
  for (const name of MANIFESTS) {
    const file = path.join(base, name);
    const manifest = JSON.parse(readFileSync(file, 'utf8'));
    const entries = manifest.plugins ?? [manifest];
    if (entries.every(entry => entry.version === version)) continue;
    stale.push(name);
    if (write) { for (const entry of entries) entry.version = version; writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`); }
  }
  return stale;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const write = !process.argv.includes('--check');
  const stale = syncCopiloto({ write });
  if (!write && stale.length) { console.error(`Versão do Copiloto diferente da do Runner em: ${stale.join(', ')}. Rode node scripts/sync-copiloto.mjs.`); process.exitCode = 1; }
}
