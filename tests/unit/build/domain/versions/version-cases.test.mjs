import assert from 'node:assert/strict';
import test from 'node:test';
import { scenesOwed } from '../../../../../src/contexts/build/domain/versions/ios-scenes.mjs';
import { VERSION_CASES, VERSION_GUIDES } from '../../../../../src/contexts/build/domain/versions/version-cases.constants.mjs';
import { deviceNotices, iosNotices, versionNote, versionNotice } from '../../../../../src/contexts/build/domain/versions/version-cases.mjs';

const codes = notices => notices.map(notice => notice.code);
const FACTS = { found: '14.0', minimum: '15.0', need: 27, have: '26.1', device: 'iPhone' };
/** What makes a sentence a way out: what the Runner does, or what the person does. */
const SOLUTION = /O Runner adapta|será instalado|Atualize|Escolha/;

test('nenhum caso entra no catálogo sem dizer a saída: o que o Runner faz, o que a pessoa faz ou o guia oficial', () => {
  for (const [code, { before, guide }] of Object.entries(VERSION_CASES)) {
    const [, told, text] = versionNote(code, FACTS), shown = before ? versionNotice(code, FACTS).message : text;
    assert.equal(told, code);
    for (const said of [shown, text]) { assert.ok(said.length > 20, code); assert.doesNotMatch(said, /undefined|null/, code); }
    assert.ok(SOLUTION.test(shown) || guide, code);
    if (guide) assert.ok(Object.values(VERSION_GUIDES).includes(guide) && guide.startsWith('https://'), code);
  }
});

test('iPhone: só é dito o que o Xcode deste Mac e o projeto têm de fato; com tudo certo não aparece nada', () => {
  assert.deepEqual(codes(iosNotices({ scenes: 'adoptable' }, '27.3')), ['IOS_SCENES_ADOPTED']);
  assert.deepEqual(codes(iosNotices({ scenes: 'own-window' }, '27.0')), ['IOS_SCENES_OWED']);
  assert.deepEqual(codes(iosNotices({ xcode: { xcode: 26 } }, '16.4')), ['XCODE_PROJECT_VERSION']);
  assert.deepEqual([iosNotices({ scenes: 'adoptable' }, '26.2'), iosNotices({ scenes: null }, '27.3'), iosNotices({}, '27.3')], [[], [], []], 'Xcode 26 não pede cenas');
});

test('aparelho mais antigo do que o app aceita é dito antes do build, no Android e no iPhone', () => {
  assert.match(deviceNotices({ minSdk: 26 }, { name: 'Pixel', sdk: 24 })[0].message, /pede Android API 26 ou mais novo, e Pixel tem API 24/);
  assert.match(deviceNotices({ minIos: '14.0', oldest: '15.0' }, { osVersion: '14.8' })[0].message, /pede iOS 15.0 .* tem iOS 14.8/);
  for (const [app, device] of [[{ minSdk: 24 }, { sdk: 24 }], [{ minSdk: 24 }, {}], [{}, { sdk: 21 }], [{ minIos: '15.0' }, { osVersion: '27.2.1' }], [{ minIos: '15.0' }, {}]]) assert.deepEqual(deviceNotices(app, device), []);
});

test('cenas: só o modelo do Capacitor é adaptado; app com cenas próprias ou desconhecido não recebe aviso', () => {
  const delegate = '@UIApplicationMain\nclass AppDelegate: UIResponder {\n var window: UIWindow?\n}', plist = '<dict><key>UIMainStoryboardFile</key><string>Main</string></dict></plist>';
  const app = { delegate, plists: [plist], sources: [] };
  assert.equal(scenesOwed(app), 'adoptable');
  assert.equal(scenesOwed({ ...app, delegate: `${delegate}\nfunc a() { window = UIWindow(frame: b) }` }), 'own-window');
  assert.equal(scenesOwed({ ...app, sources: ['class S: UIWindowSceneDelegate {}'] }), null);
  assert.equal(scenesOwed({ ...app, plists: [plist.replace('<dict>', '<dict><key>UIApplicationSceneManifest</key><dict></dict>')] }), null);
  for (const unknown of [{ ...app, delegate: null }, { ...app, plists: [] }]) assert.equal(scenesOwed(unknown), null);
});
