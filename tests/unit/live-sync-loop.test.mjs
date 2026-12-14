import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { startLiveSync } from '../../src/infrastructure/live-sync.mjs';
import { fixture } from '../helpers.mjs';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function setup(t) {
  const root = await fixture(t), source = path.join(root, 'source'), session = path.join(root, 'sessions/s1');
  await mkdir(path.join(source, 'ios/App/App'), { recursive: true }); await mkdir(path.join(session, 'workspace'), { recursive: true });
  const changes = [], issues = [];
  const live = await startLiveSync({ sourceRoot: source, sessionRoot: session, workspace: 'workspace', workspaceDir: 'workspace', excludes: ['node_modules'], debounceMs: 40,
    onChange: async event => { changes.push(event.relative); }, onIssue: async event => { issues.push(event); } });
  t.after(() => live.stop());
  return { source, session, live, changes, issues };
}

test('um arquivo sujo da origem é aplicado uma vez só, e o que o build escreve depois no destino fica intacto', async t => {
  const { source, session, live, changes } = await setup(t);
  await writeFile(path.join(source, 'ios/App/App/Info.plist'), 'sujo');
  await live.reconcile('ios/App/App/Info.plist');
  await wait(400);
  await writeFile(path.join(session, 'workspace/ios/App/App/Info.plist'), 'gerado pelo build');
  await wait(5000);
  assert.equal(await readFile(path.join(session, 'workspace/ios/App/App/Info.plist'), 'utf8'), 'gerado pelo build');
  assert.equal(changes.filter(item => item === 'ios/App/App/Info.plist').length, 1);
});

test('editar de verdade a origem continua propagando, uma vez por mudança', async t => {
  const { source, session, live, changes } = await setup(t);
  await writeFile(path.join(source, 'a.ts'), 'um');
  await live.reconcile('a.ts');
  await writeFile(path.join(source, 'a.ts'), 'dois');
  await wait(500); await live.flush();
  assert.equal(await readFile(path.join(session, 'workspace/a.ts'), 'utf8'), 'dois');
  await wait(1500);
  assert(changes.filter(item => item === 'a.ts').length <= 3, `aplicou ${changes.length} vezes`);
});

test('o que os scripts do projeto geram (config do Capacitor em ios/) nunca é sobrescrito pelo arquivo sujo: pede reinício', async t => {
  const { source, session, live, issues } = await setup(t);
  await mkdir(path.join(session, 'workspace/ios/App/App'), { recursive: true });
  await writeFile(path.join(session, 'workspace/ios/App/App/capacitor.config.json'), '{"plugins":36}');
  await writeFile(path.join(source, 'ios/App/App/capacitor.config.json'), '{"plugins":28}');
  await live.reconcile('ios/App/App/capacitor.config.json');
  await wait(1500);
  assert.equal(await readFile(path.join(session, 'workspace/ios/App/App/capacitor.config.json'), 'utf8'), '{"plugins":36}');
  assert(issues.some(item => item.eventCode === 'LIVE_RESTART_REQUIRED' && item.relative === 'ios/App/App/capacitor.config.json'));
});

test('um diretório removido e recriado igual (troca de branch) volta a ser copiado inteiro', async t => {
  const { source, session, live } = await setup(t);
  await mkdir(path.join(source, 'dir'), { recursive: true });
  await writeFile(path.join(source, 'dir/a.ts'), 'um');
  await live.reconcile('dir/a.ts');
  assert.equal(await readFile(path.join(session, 'workspace/dir/a.ts'), 'utf8'), 'um');
  await rm(path.join(source, 'dir'), { recursive: true });
  await live.reconcile('dir');
  await assert.rejects(readFile(path.join(session, 'workspace/dir/a.ts'), 'utf8'));
  await mkdir(path.join(source, 'dir'), { recursive: true });
  await writeFile(path.join(source, 'dir/a.ts'), 'um');
  await live.reconcile('dir/a.ts');
  assert.equal(await readFile(path.join(session, 'workspace/dir/a.ts'), 'utf8'), 'um');
});
