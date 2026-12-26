import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const src = path.resolve(import.meta.dirname, '../../../../src');
const ORDER = ['entry', 'prerequisites', 'housekeeping', 'agents', 'updates', 'sessions', 'build', 'installs', 'observation', 'devices', 'device-route',
  'projects', 'source', 'toolchain', 'settings', 'shared'];
const LAYERS = ['application', 'infrastructure', 'domain'];

const contextOf = file => file.startsWith('shared/') ? 'shared' : /^contexts\/([^/]+)\//.exec(file)?.[1] ?? 'entry';
const layerOf = file => /^contexts\/[^/]+\/([^/]+)\//.exec(file)?.[1];
const IMPORT = /^(?:import|export)\b[^;'"]*?\bfrom\s*['"](\.[^'"]+)['"]|^import\s*['"](\.[^'"]+)['"]|\bawait import\(\s*['"](\.[^'"]+)['"]\s*\)/gm;

async function links() {
  const found = [];
  for (const entry of await readdir(src, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.mjs')) continue;
    const absolute = path.join(entry.parentPath, entry.name), from = path.relative(src, absolute).replaceAll('\\', '/');
    for (const match of (await readFile(absolute, 'utf8')).matchAll(IMPORT)) {
      const to = path.relative(src, path.resolve(entry.parentPath, match[1] ?? match[2] ?? match[3])).replaceAll('\\', '/');
      if (to.endsWith('.mjs') && !to.startsWith('..')) found.push({ from, to });
    }
  }
  return found;
}

test('cada assunto só importa os que estão abaixo dele', async () => {
  const all = await links();
  assert.ok(all.length > 800, `a varredura achou só ${all.length} dependências`);
  for (const { from, to } of all) for (const file of [from, to]) assert.ok(ORDER.includes(contextOf(file)), `${file} está num assunto fora da ordem`);
  const upward = all.filter(({ from, to }) => contextOf(from) !== contextOf(to) && ORDER.indexOf(contextOf(to)) < ORDER.indexOf(contextOf(from)));
  assert.deepEqual(upward.map(({ from, to }) => `${from} -> ${to}`), []);
});

test('dentro de um assunto, domain não importa application nem infrastructure, e infrastructure não importa application', async () => {
  const wrong = (await links()).filter(({ from, to }) => layerOf(from) && layerOf(to) && LAYERS.indexOf(layerOf(to)) < LAYERS.indexOf(layerOf(from)));
  assert.deepEqual(wrong, []);
});
