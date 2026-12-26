import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdir, readdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fixture } from '../../support/core/helpers.mjs';
import { dependencyKey } from '../../../src/contexts/source/infrastructure/dependencies/key/dependency-key.mjs';
import { ensureDependencies } from '../../../src/contexts/source/infrastructure/dependencies/cache/deps-cache.mjs';

const REGISTRY = process.env.MR_TEST_REGISTRY ?? 'https://registry.npmjs.org/';
const npmCliPath = path.join(path.dirname(realpathSync(process.execPath)), '../lib/node_modules/npm/bin/npm-cli.js');
const node = { version: process.versions.node, nodePath: process.execPath, npmCliPath };

for (const [manager, version, lockfile] of [['pnpm', '10.34.9', 'pnpm-lock.yaml'], ['yarn', '1.22.22', 'yarn.lock']]) {
  test(`workspace ${manager} instala de verdade pelo registro npm e roda na pasta do app`, async t => {
    const root = await fixture(t);
    const install = { manager, version, berry: false, root: '../..', lockfile, members: ['apps/web'] };
    const session = async name => {
      const workspace = path.join(root, 'sessions', name, 'workspace');
      await mkdir(path.dirname(workspace), { recursive: true });
      await cp(new URL(`../../fixtures/package-managers/${manager}/`, import.meta.url), workspace, { recursive: true });
      return path.join(workspace, 'apps/web');
    };
    const first = await session('one');
    const installed = await ensureDependencies(first, node, REGISTRY, { root, mode: 'web', install });
    assert.equal(installed.lockfileAbsent, false);
    assert.equal(execFileSync(process.execPath, ['-e', "console.log(require('is-number')(5))"], { cwd: first, encoding: 'utf8' }).trim(), 'true');
    const second = await session('two');
    const reused = await ensureDependencies(second, node, REGISTRY, { root, mode: 'web', install });
    assert.equal(reused.key, installed.key);
    assert.equal(reused.key, (await dependencyKey(second, node.version, REGISTRY, install)).key);
    assert.deepEqual((await readdir(path.join(root, 'runtimes/package-managers'))).filter(name => !name.includes('.tmp-')), [`${manager}@${version}`]);
    assert.equal(execFileSync(process.execPath, ['-e', "console.log(require('is-number')(5))"], { cwd: second, encoding: 'utf8' }).trim(), 'true');
  });
}
