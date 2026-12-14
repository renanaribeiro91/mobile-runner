import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

// Falha se um valor específico desta máquina/usuário for escrito em código ou contratos versionados.
const FORBIDDEN = [/\/Users\/[a-z0-9._-]+/i, /\/private\/tmp\/claude-/, /scratchpad/i, /\brenans\b/i, /renan\.admribeiro/i];
const ROOTS = ['src', 'electron', 'ui/src', 'profiles', 'scripts'];

async function files(directory) {
  const out = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) out.push(...await files(file));
    else if (/\.(mjs|cjs|js|ts|tsx|json)$/.test(entry.name)) out.push(file);
  }
  return out;
}

test('código e contratos não contêm caminhos, usuário ou IDs desta máquina', async () => {
  const hits = [];
  for (const root of ROOTS) {
    for (const file of await files(path.join(process.cwd(), root))) {
      const text = await readFile(file, 'utf8');
      for (const pattern of FORBIDDEN) if (pattern.test(text)) hits.push(`${path.relative(process.cwd(), file)}: ${pattern}`);
    }
  }
  assert.deepEqual(hits, []);
});
