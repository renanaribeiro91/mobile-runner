import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { carryNativeProject } from '../../../../../../src/contexts/build/infrastructure/native/branch/local-files.mjs';

async function folders(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'runner-carry-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const from = path.join(root, 'local'), to = path.join(root, 'work');
  await mkdir(path.join(from, 'ios/App/App.xcodeproj'), { recursive: true });
  await mkdir(path.join(from, 'ios/App/Pods/Alamofire'), { recursive: true });
  await mkdir(path.join(from, 'ios/App/build'), { recursive: true });
  await mkdir(to, { recursive: true });
  await writeFile(path.join(from, 'ios/App/App.xcodeproj/project.pbxproj'), 'PRODUCT_BUNDLE_IDENTIFIER = br.com.exemplo.app;');
  await writeFile(path.join(from, 'ios/App/Pods/Alamofire/a.swift'), 'x');
  await writeFile(path.join(from, 'ios/App/build/out.o'), 'x');
  await writeFile(path.join(from, 'ios/App/big.bin'), '');
  await truncate(path.join(from, 'ios/App/big.bin'), 257 * 1024 * 1024);
  await writeFile(path.join(from, 'ios/App/libmapa.a'), Buffer.alloc(2 * 1024 * 1024));
  await writeFile(path.join(from, 'ios/App/Loja.ipa'), 'x');
  await symlink('/etc/hosts', path.join(from, 'ios/App/link'));
  return { from, to };
}

test('o projeto nativo fora do Git vem da pasta da pessoa, com as bibliotecas grandes e sem Pods, build, links nem apps prontos', async t => {
  const { from, to } = await folders(t);
  const skipped = [];
  assert.equal(await carryNativeProject({ from, to, platform: 'ios', onSkip: relative => skipped.push(relative) }), 2);
  assert.match(await readFile(path.join(to, 'ios/App/App.xcodeproj/project.pbxproj'), 'utf8'), /br\.com\.exemplo\.app/);
  assert.deepEqual((await readdir(path.join(to, 'ios/App'))).sort(), ['App.xcodeproj', 'libmapa.a']);
  assert.deepEqual(skipped, ['ios/App/big.bin']);
});

test('o que a versão já tem vence, e plataforma sem projeto nativo não leva nada', async t => {
  const { from, to } = await folders(t);
  await mkdir(path.join(to, 'ios/App/App.xcodeproj'), { recursive: true });
  await writeFile(path.join(to, 'ios/App/App.xcodeproj/project.pbxproj'), 'da versão');
  await writeFile(path.join(to, 'ios/Gemfile'), 'da versão');
  assert.equal(await carryNativeProject({ from, to, platform: 'ios' }), 1);
  assert.equal(await readFile(path.join(to, 'ios/App/App.xcodeproj/project.pbxproj'), 'utf8'), 'da versão');
  assert.equal(await carryNativeProject({ from, to, platform: 'android' }), 0);
  assert.equal(await carryNativeProject({ from, to, platform: 'web' }), 0);
});
