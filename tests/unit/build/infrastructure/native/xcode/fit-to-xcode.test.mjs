import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fitToXcode } from '../../../../../../src/contexts/build/infrastructure/native/xcode/fit-to-xcode.mjs';
import { runnerScenes } from '../../../../../../src/contexts/build/infrastructure/native/xcode/ios-scenes.mjs';

const DELEGATE = `import UIKit
import Capacitor

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    func applicationDidBecomeActive(_ application: UIApplication) { window?.viewWithTag(9)?.removeFromSuperview() } // window = nil
}
`;
const plist = (extra = '') => `<?xml version="1.0"?>\n<plist version="1.0">\n<dict>\n\t<key>UIMainStoryboardFile</key>\n\t<string>Main</string>\n${extra}</dict>\n</plist>\n`;
const project = (...targets) => ['INFOPLIST_FILE = App/Info.plist;', ...targets.map(target => `IPHONEOS_DEPLOYMENT_TARGET = ${target};`)].join('\n');

async function copy(t, { delegate = DELEGATE, info = plist(), files = {} } = {}) {
  const work = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-fit-')));
  t.after(() => rm(work, { recursive: true, force: true }));
  const all = { 'App/AppDelegate.swift': delegate, 'App/Info.plist': info, 'App.xcodeproj/project.pbxproj': project('14.0', '16.4'), 'Pods/Pods.xcodeproj/project.pbxproj': project('9.0'), ...files };
  for (const [name, text] of Object.entries(all)) { const file = path.join(work, 'ios/App', name); await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, text); }
  return { work, read: name => readFile(path.join(work, 'ios/App', name), 'utf8') };
}
const xcode = (version, oldest) => ({ toolchain: async () => version, oldest: async () => oldest });
const XCODE_27 = xcode('Xcode 27.3\nBuild version 27C47', '15.0');

test('Xcode 27: a cópia adota cenas com o storyboard do app e só o alvo que ele recusa sobe; repetir não muda nada', async t => {
  const { work, read } = await copy(t);
  await fitToXcode(work, XCODE_27);
  assert.equal(await runnerScenes(work), true);
  const swift = await read('App/AppDelegate.swift'), info = await read('App/Info.plist');
  assert.ok(swift.startsWith(DELEGATE), 'o código do app fica como estava');
  assert.match(info, /RunnerSceneDelegate<\/string>\s*<key>UISceneStoryboardFile<\/key>\s*<string>Main</);
  assert.equal(await read('App.xcodeproj/project.pbxproj'), project('15.0', '16.4'));
  assert.equal(await read('Pods/Pods.xcodeproj/project.pbxproj'), project('15.0'));
  await fitToXcode(work, XCODE_27);
  assert.deepEqual([await read('App/AppDelegate.swift'), await read('App/Info.plist')], [swift, info]);
});

test('Xcode 26 ou que não respondeu: a cópia não muda', async t => {
  for (const tools of [xcode('Xcode 26.4\nBuild version 17E1', '12.0'), xcode(null, null)]) {
    const { work, read } = await copy(t, { files: { 'Pods/Pods.xcodeproj/project.pbxproj': project('12.0') } });
    await fitToXcode(work, tools);
    assert.deepEqual([await read('App/AppDelegate.swift'), await read('App/Info.plist'), await read('App.xcodeproj/project.pbxproj')], [DELEGATE, plist(), project('14.0', '16.4')]);
  }
});

test('app que já tem cenas, que cria a própria janela ou que não é o modelo do Capacitor fica como está', async t => {
  const cases = {
    'cenas no Info.plist': { info: plist('\t<key>UIApplicationSceneManifest</key>\n\t<dict/>\n') },
    'cena em outro arquivo': { files: { 'App/SceneDelegate.swift': 'class SceneDelegate: UIResponder, UIWindowSceneDelegate {}' } },
    'janela própria': { delegate: DELEGATE.replace('removeFromSuperview() }', 'removeFromSuperview(); window = UIWindow(frame: UIScreen.main.bounds) }') },
    'janela exigida cedo': { delegate: DELEGATE.replace('window?.viewWithTag', 'window!.viewWithTag') },
    'SwiftUI': { delegate: '@main\nstruct Loja: App { }\n' },
    'sem storyboard': { info: plist().replace('UIMainStoryboardFile', 'Outra') },
  };
  for (const [name, shape] of Object.entries(cases)) {
    const { work, read } = await copy(t, shape);
    await fitToXcode(work, XCODE_27);
    assert.deepEqual([await runnerScenes(work), await read('App/Info.plist')], [false, shape.info ?? plist()], name);
  }
});

test('um arquivo que é link para fora da cópia nunca é escrito', { skip: process.platform === 'win32' && 'links pedem permissão no Windows' }, async t => {
  const { work } = await copy(t), outside = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-own-')));
  t.after(() => rm(outside, { recursive: true, force: true }));
  const inCopy = path.join(work, 'ios/App/App/AppDelegate.swift'), own = path.join(outside, 'AppDelegate.swift');
  await rename(inCopy, own); await symlink(own, inCopy);
  await fitToXcode(work, XCODE_27);
  assert.equal(await readFile(own, 'utf8'), DELEGATE);
  assert.equal(await readFile(path.join(work, 'ios/App/App/Info.plist'), 'utf8'), plist());
});
