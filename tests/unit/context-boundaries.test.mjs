import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const src = path.resolve(import.meta.dirname, '../../src');
const ORDER = ['entry', 'prerequisites', 'housekeeping', 'agents', 'updates', 'sessions', 'build', 'installs', 'observation', 'devices', 'device-route',
  'projects', 'source', 'toolchain', 'settings', 'shared'];
const LAYERS = ['application', 'infrastructure', 'domain'];

// Dependências que ainda sobem na ordem. A lista só diminui: resolvida uma, a linha sai daqui.
const PENDING = [
  'contexts/device-route/infrastructure/share-proxy.mjs -> contexts/observation/infrastructure/capture/page-bootstrap.mjs',
  'contexts/devices/application/device-control.mjs -> contexts/agents/application/approvals.mjs',
  'contexts/projects/application/config-transfer.mjs -> contexts/housekeeping/infrastructure/data-migrations.mjs',
  'contexts/projects/application/contract-file.mjs -> contexts/sessions/application/plan-session.mjs',
  'contexts/projects/application/project-steps.mjs -> contexts/build/infrastructure/angular-cli.mjs',
  'contexts/projects/application/project-steps.mjs -> contexts/build/infrastructure/angular-mfe-web.mjs',
  'contexts/sessions/application/plan-session.mjs -> contexts/housekeeping/application/cache-prune.mjs',
  'contexts/toolchain/infrastructure/java-runtime.mjs -> contexts/build/infrastructure/native-build.mjs',
  'contexts/toolchain/infrastructure/node-runtime.mjs -> contexts/build/infrastructure/angular-mfe-web.mjs',
  'contexts/toolchain/infrastructure/toolchain-install.mjs -> contexts/build/infrastructure/native-build.mjs',
  'contexts/toolchain/infrastructure/toolchain-install.mjs -> contexts/devices/infrastructure/devices.mjs',
  'shared/process/output-blocks.mjs -> contexts/build/infrastructure/angular-mfe-web.mjs',
  'shared/process/spawn-guardian.mjs -> contexts/build/infrastructure/engine-entry.mjs',
  'shared/process/supervised-command.mjs -> contexts/toolchain/infrastructure/toolchains.mjs',
];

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

test('cada assunto só importa os que estão abaixo dele, fora as pendências listadas', async () => {
  const all = await links();
  assert.ok(all.length > 800, `a varredura achou só ${all.length} dependências`);
  for (const { from, to } of all) for (const file of [from, to]) assert.ok(ORDER.includes(contextOf(file)), `${file} está num assunto fora da ordem`);
  const upward = all.filter(({ from, to }) => contextOf(from) !== contextOf(to) && ORDER.indexOf(contextOf(to)) < ORDER.indexOf(contextOf(from)));
  assert.deepEqual([...new Set(upward.map(({ from, to }) => `${from} -> ${to}`))].sort(), [...PENDING].sort());
});

test('dentro de um assunto, domain não importa application nem infrastructure, e infrastructure não importa application', async () => {
  const wrong = (await links()).filter(({ from, to }) => layerOf(from) && layerOf(to) && LAYERS.indexOf(layerOf(to)) < LAYERS.indexOf(layerOf(from)));
  assert.deepEqual(wrong, []);
});
