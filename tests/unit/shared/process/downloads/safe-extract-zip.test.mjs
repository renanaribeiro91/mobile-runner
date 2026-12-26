import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { fixture } from '../../../../support/core/helpers.mjs';
import { extractArchive } from '../../../../../src/shared/process/downloads/safe-extract.mjs';
import { resolveBinary } from '../../../../../src/shared/process/execution/binary/resolve-binary.mjs';

const run = promisify(execFile);
const zip = process.platform === 'win32' ? null : await resolveBinary('zip').catch(() => null);
const unzip = process.platform === 'win32' ? null : await resolveBinary('unzip').catch(() => null);
const allowed = name => name === 'cmdline-tools' || name.startsWith('cmdline-tools/');

test('no Linux o .zip é lido e extraído com unzip, com as mesmas proteções', { skip: !zip || !unzip }, async t => {
  const root = await fixture(t);
  await mkdir(path.join(root, 'src/cmdline-tools/bin'), { recursive: true });
  await writeFile(path.join(root, 'src/cmdline-tools/bin/sdkmanager'), 'x');
  await run(zip, ['-qr', path.join(root, 'ok.zip'), 'cmdline-tools'], { cwd: path.join(root, 'src') });
  await mkdir(path.join(root, 'out'));
  await extractArchive(path.join(root, 'ok.zip'), path.join(root, 'out'), { allowedName: allowed, platform: 'linux' });
  assert.equal(await readFile(path.join(root, 'out/cmdline-tools/bin/sdkmanager'), 'utf8'), 'x');
  await mkdir(path.join(root, 'src2'));
  await writeFile(path.join(root, 'src2/fora.txt'), 'x');
  await run(zip, ['-q', path.join(root, 'fora.zip'), 'fora.txt'], { cwd: path.join(root, 'src2') });
  await assert.rejects(extractArchive(path.join(root, 'fora.zip'), path.join(root, 'out'), { allowedName: allowed, platform: 'linux' }), { code: 'TOOLCHAIN_INSTALL_FAILED' });
  await symlink('/etc', path.join(root, 'src/cmdline-tools/link'));
  await run(zip, ['-qry', path.join(root, 'link.zip'), 'cmdline-tools'], { cwd: path.join(root, 'src') });
  await assert.rejects(extractArchive(path.join(root, 'link.zip'), path.join(root, 'out'), { allowedName: allowed, platform: 'linux' }), { code: 'TOOLCHAIN_INSTALL_FAILED' });
});

test('no Linux sem unzip o erro aponta o item unzip', async t => {
  const root = await fixture(t);
  await writeFile(path.join(root, 'a.zip'), '');
  await assert.rejects(extractArchive(path.join(root, 'a.zip'), root, { allowedName: allowed, platform: 'linux', resolve: async () => { throw new Error('sem binário'); } }), { code: 'UNZIP_REQUIRED' });
});
