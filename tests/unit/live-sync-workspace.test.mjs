import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { startLiveSync } from '../../src/contexts/source/infrastructure/live-sync.mjs';
import { fixture } from '../helpers.mjs';

test('Live Reload copia edição do working copy para o workspace da sessão e ignora node_modules', async t => {
  const root = await fixture(t), source = path.join(root, 'source'), session = path.join(root, 'sessions/s1');
  await mkdir(path.join(source, 'src'), { recursive: true }); await mkdir(path.join(session, 'workspace'), { recursive: true });
  const live = await startLiveSync({ sourceRoot: source, sessionRoot: session, workspace: 'workspace', workspaceDir: 'workspace',
    excludes: ['node_modules'], debounceMs: 40 });
  t.after(() => live.stop());
  await writeFile(path.join(source, 'src/a.ts'), 'export const a = 1;');
  await mkdir(path.join(source, 'node_modules'), { recursive: true }); await writeFile(path.join(source, 'node_modules/x.js'), 'x');
  await new Promise(resolve => setTimeout(resolve, 300)); await live.flush();
  assert.equal(await readFile(path.join(session, 'workspace/src/a.ts'), 'utf8'), 'export const a = 1;');
  await assert.rejects(readFile(path.join(session, 'workspace/node_modules/x.js')), { code: 'ENOENT' });
});

test('fora do macOS a cópia atômica clona quando o disco clona e copia quando não clona', async t => {
  const root = await fixture(t), source = path.join(root, 'source'), session = path.join(root, 'sessions/s1');
  await mkdir(source, { recursive: true }); await mkdir(path.join(session, 'workspace'), { recursive: true });
  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { value: 'linux' });
  t.after(() => Object.defineProperty(process, 'platform', platform));
  const live = await startLiveSync({ sourceRoot: source, sessionRoot: session, workspace: 'workspace', workspaceDir: 'workspace', debounceMs: 40 });
  t.after(() => live.stop());
  await writeFile(path.join(source, 'a.ts'), 'export const a = 1;');
  await live.reconcile('a.ts');
  assert.equal(await readFile(path.join(session, 'workspace/a.ts'), 'utf8'), 'export const a = 1;');
});

test('o que os passos do projeto reescreveram no workspace não é alteração da pessoa nem pede reinício', async t => {
  const root = await fixture(t), source = path.join(root, 'source'), session = path.join(root, 'sessions/s1');
  await mkdir(path.join(source, 'src'), { recursive: true }); await mkdir(path.join(session, 'workspace/src'), { recursive: true });
  await writeFile(path.join(source, 'package.json'), '{"a":1}'); await writeFile(path.join(session, 'workspace/package.json'), '{"a":1}');
  const issues = [];
  const live = await startLiveSync({ sourceRoot: source, sessionRoot: session, workspace: 'workspace', workspaceDir: 'workspace', debounceMs: 40, onIssue: event => issues.push(event) });
  t.after(() => live.stop());
  await new Promise(resolve => setTimeout(resolve, 20));
  await writeFile(path.join(session, 'workspace/package.json'), '{"a":2}');
  await writeFile(path.join(session, 'workspace/src/environment.ts'), 'generated');
  await writeFile(path.join(source, 'package.json'), '{"a":3}'); await writeFile(path.join(source, 'src/environment.ts'), 'folder');
  await live.reconcile('package.json'); await live.reconcile('src/environment.ts');
  assert.deepEqual(issues, []);
  assert.equal(await readFile(path.join(session, 'workspace/src/environment.ts'), 'utf8'), 'generated');
});
