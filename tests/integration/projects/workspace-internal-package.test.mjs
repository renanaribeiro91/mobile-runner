import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fixture } from '../../support/core/helpers.mjs';
import { ensureDependencies } from '../../../src/contexts/source/infrastructure/dependencies/cache/deps-cache.mjs';

const REGISTRY = process.env.MR_TEST_REGISTRY ?? 'https://registry.npmjs.org/';
const npmCliPath = path.join(path.dirname(realpathSync(process.execPath)), '../lib/node_modules/npm/bin/npm-cli.js');
const node = { version: process.versions.node, nodePath: process.execPath, npmCliPath };
const resolveFromApp = cwd => execFileSync(process.execPath,
  ['-e', "console.log(require('@t/lib')(), require('is-number')(5))"], { cwd, encoding: 'utf8' }).trim();

const MANAGERS = [['pnpm', 'pnpm', '10.34.9', false], ['yarn', 'yarn', '1.22.22', false], ['npm', 'npm', null, false], ['berry', 'yarn', '4.9.2', true]];
for (const [fixtureName, manager, version, berry] of MANAGERS) {
  test(`workspace ${fixtureName}: pacote interno resolve para o código da própria sessão e o cache segue valendo`, async t => {
    const root = await fixture(t);
    const install = { manager, version, berry, root: '../..', lockfile: null, members: ['apps/web', 'packages/lib'] };
    const session = async name => {
      const workspace = path.join(root, 'sessions', name, 'workspace');
      await mkdir(path.dirname(workspace), { recursive: true });
      await cp(new URL(`../../fixtures/package-managers-internal/${fixtureName}/`, import.meta.url), workspace, { recursive: true });
      return workspace;
    };
    const one = await session('one');
    const first = await ensureDependencies(path.join(one, 'apps/web'), node, REGISTRY, { root, mode: 'web', install });
    assert.equal(resolveFromApp(path.join(one, 'apps/web')), 'lib-ok true');
    const two = await session('two');
    await writeFile(path.join(two, 'packages/lib/index.js'), "module.exports = () => 'lib-two';\n");
    const second = await ensureDependencies(path.join(two, 'apps/web'), node, REGISTRY, { root, mode: 'web', install });
    assert.equal(second.key, first.key);
    assert.equal(resolveFromApp(path.join(two, 'apps/web')), 'lib-two true');
    assert.equal(await readFile(path.join(one, 'packages/lib/index.js'), 'utf8'), "module.exports = () => 'lib-ok';\n");
  });
}
