import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile, chmod } from 'node:fs/promises';
import path from 'node:path';
import { resolveNode } from '../../../../../../src/contexts/toolchain/infrastructure/node/resolve/resolve-node.mjs';
import { fixture } from '../../../../../support/core/helpers.mjs';

// A runtime scanned on first run answers slowly; it must still win over any Node installed on the host.
test('runtime do Runner lento no primeiro uso não cede lugar ao Node do host', { skip: process.platform === 'win32' }, async t => {
  const root = await fixture(t);
  const workspace = path.join(root, 'workspace'), location = path.join(root, 'runtimes', 'v9.9.9');
  await mkdir(workspace); await writeFile(path.join(workspace, '.nvmrc'), '9.9.9');
  await mkdir(path.join(location, 'bin'), { recursive: true }); await mkdir(path.join(location, 'lib/node_modules/npm/bin'), { recursive: true });
  await writeFile(path.join(location, 'bin/node'), '#!/bin/sh\nsleep 6\necho v9.9.9\n'); await chmod(path.join(location, 'bin/node'), 0o755);
  await writeFile(path.join(location, 'lib/node_modules/npm/bin/npm-cli.js'), '');
  const found = await resolveNode(workspace, {}, { runtimeDir: path.join(root, 'runtimes'), env: { PATH: process.env.PATH, HOME: root } });
  assert.equal(found.nodePath, path.join(location, 'bin/node'));
});
