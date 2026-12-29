import assert from 'node:assert/strict';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { presentItem } from '../../../../../src/contexts/prerequisites/application/checks/doctor.mjs';
import { executable } from '../../../../../src/contexts/prerequisites/application/tools/check-program.mjs';
import { cocoapodsAnswer, gitAnswer, simulatorItem } from '../../../../../src/contexts/prerequisites/application/tools/check-xcode-tools.mjs';
import { iosRuntimeOnDisk } from '../../../../../src/contexts/toolchain/infrastructure/apple/simulator-runtime.mjs';

const terms = { id: 'xcode', status: 'missing', code: 'XCODE_LICENSE_REQUIRED', message: '' }, absent = { ...terms, code: 'XCODE_REQUIRED' }, ready = { id: 'xcode', status: 'ok', message: '' };
const failed = { id: 'simctl', status: 'missing', code: 'PREREQ_MISSING', message: 'Simulador do iPhone não encontrado.' };

test('termos do Xcode pendentes: CocoaPods e Simulador que estão no Mac continuam prontos; só o Xcode é pendência', async () => {
  const pod = { id: 'cocoapods', status: 'missing', code: 'TOOL_BROKEN', message: '' }, none = { ...pod, code: 'PREREQ_MISSING' };
  assert.equal(cocoapodsAnswer(pod, terms).status, 'ok');
  assert.equal(cocoapodsAnswer(none, terms).code, 'AFTER_XCODE', 'instalar agora daria erro');
  assert.equal(cocoapodsAnswer(none, ready), none);
  assert.equal(cocoapodsAnswer(pod, ready), pod);
  assert.equal((await simulatorItem(failed, terms, async () => true)).status, 'ok');
});

test('Simulador: ausente de verdade oferece instalar; sem Xcode, vem depois dele e não oferece o que não daria certo', async () => {
  const never = async () => { throw new Error('não deveria olhar o disco'); };
  const noRuntime = { ...failed, code: 'NO_IOS_RUNTIME' };
  assert.equal(await simulatorItem(noRuntime, ready, never), noRuntime);
  const later = await simulatorItem(failed, absent, async () => false);
  assert.deepEqual([later.status, later.code], ['warn', 'AFTER_XCODE']);
  assert.equal(presentItem(later).prerequisite, undefined);
  const first = await simulatorItem(failed, ready, never);
  assert.equal(first.code, 'NATIVE_XCODE_FIRST_LAUNCH');
  if (process.platform === 'darwin') assert.equal(presentItem(first).prerequisite.installId, 'xcode-terms');
});

test('termos do Xcode: o Git da Apple parado por eles leva ao aceite, não a instalar o Git', () => {
  const git = { id: 'git', status: 'missing', code: 'PREREQ_MISSING', message: 'Git não encontrado.' }, works = { id: 'git', status: 'ok', message: '' };
  assert.equal(gitAnswer(git, ready), git);
  assert.equal(gitAnswer(works, terms), works);
  if (process.platform !== 'darwin') return;
  assert.equal(presentItem(gitAnswer(git, terms)).prerequisite.installId, 'xcode-terms');
  assert.equal(presentItem(terms).prerequisite.installId, 'xcode-terms');
  assert.equal(presentItem({ ...terms, code: 'XCODE_NOT_SELECTED' }).prerequisite.installId, 'xcode-open');
});

test('o registro do Mac diz se há simulador de iPhone; de outro aparelho não conta', async () => {
  const says = id => iosRuntimeOnDisk(async () => ({ stdout: `"bundleIdentifier" => "com.apple.CoreSimulator.SimRuntime.${id}"` }));
  assert.equal(await says('iOS-26-5'), true);
  assert.equal(await says('watchOS-26-5'), false);
  assert.equal(await iosRuntimeOnDisk(async () => { throw new Error('sem registro'); }), false);
});

test('programa que está aqui nunca é dito como não encontrado: lento conta como instalado, com defeito diz que precisa de conserto', { skip: process.platform === 'win32' && 'usa scripts do shell' }, async t => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'programas-')); t.after(() => rm(folder, { recursive: true, force: true }));
  const program = async (name, body) => { await writeFile(path.join(folder, name), `#!/bin/sh\n${body}\n`); await chmod(path.join(folder, name), 0o755); };
  await program('lento-mr', 'exec sleep 5'); await program('quebrado-mr', 'exit 3');
  const ask = (name, timeout) => executable('x', 'Ferramenta', name, [], { extraDirs: [folder], timeout });
  const slow = await ask('lento-mr', 300), broken = await ask('quebrado-mr');
  assert.deepEqual([slow.status, slow.message], ['ok', 'Ferramenta instalado.']);
  assert.deepEqual([broken.status, broken.code], ['missing', 'TOOL_BROKEN']);
  assert.equal((await ask('ausente-mr')).message, 'Ferramenta não encontrado.');
});
