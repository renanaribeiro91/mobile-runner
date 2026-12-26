import test from 'node:test';
import assert from 'node:assert/strict';
import { androidFacts, androidTasks, capacitorConfigFacts, capacitorPackageFacts, iosFacts } from '../../../../../../src/contexts/projects/infrastructure/inspection/native/native.mjs';

test('capacitor.config json e ts: só valores literais, sem executar o arquivo', () => {
  assert.deepEqual(capacitorConfigFacts('{"appId":"com.acme.app","appName":"Acme","webDir":"www"}', 'capacitor.config.json'),
    { file: 'capacitor.config.json', appId: 'com.acme.app', appName: 'Acme', webDir: 'www', liveServer: false });
  const ts = `import type { CapacitorConfig } from '@capacitor/cli';\nconst config: CapacitorConfig = { appId: 'io.ionic.starter', appName: process.env.NAME, webDir: "dist/app/browser", server: { url: 'http://x' } };`;
  assert.deepEqual(capacitorConfigFacts(ts, 'capacitor.config.ts'), { file: 'capacitor.config.ts', appId: 'io.ionic.starter', appName: null, webDir: 'dist/app/browser', liveServer: true });
  assert.equal(capacitorConfigFacts('{inválido', 'capacitor.config.json').appId, null);
});

test('versão do Capacitor e plugins nativos do package.json', () => {
  const facts = capacitorPackageFacts({ dependencies: { '@capacitor/core': '^6.1.0', '@capacitor/camera': '6', '@capacitor/android': '6', 'cordova-plugin-x': '1', '@capacitor-community/sqlite': '5', 'rxjs': '7' }, devDependencies: { '@capacitor/cli': '6' } });
  assert.deepEqual(facts, { version: '^6.1.0', major: 6, plugins: ['@capacitor-community/sqlite', '@capacitor/camera', 'cordova-plugin-x'] });
  assert.deepEqual(capacitorPackageFacts({}), { version: null, major: null, plugins: [] });
});

test('Gradle Groovy: applicationId, flavors com sufixo e tarefas por flavor', () => {
  const groovy = `android {
    namespace "com.acme.app"
    defaultConfig {
        applicationId "com.acme.app"
        minSdkVersion 23
    }
    flavorDimensions "env"
    productFlavors {
        dsv { dimension "env"; applicationIdSuffix ".dsv" }
        prod { dimension "env" }
    }
    buildTypes {
        release { minifyEnabled true }
    }
}`;
  const facts = androidFacts(groovy);
  assert.equal(facts.applicationId, 'com.acme.app');
  assert.equal(facts.minSdk, 23);
  assert.deepEqual(facts.flavors.map(flavor => [flavor.name, flavor.applicationIdSuffix]), [['dsv', '.dsv'], ['prod', null]]);
  assert.deepEqual(androidTasks(facts), ['assembleDsvDebug', 'assembleDsvRelease', 'assembleProdDebug', 'assembleProdRelease']);
});

test('Gradle Kotlin DSL e projeto sem flavors', () => {
  const kts = `android {\n  defaultConfig { applicationId = "com.acme.kts" }\n  productFlavors {\n    create("alpha") { applicationId = "com.acme.alpha" }\n    create("beta") { }\n  }\n}`;
  const facts = androidFacts(kts);
  assert.deepEqual(facts.flavors.map(flavor => [flavor.name, flavor.applicationId]), [['alpha', 'com.acme.alpha'], ['beta', null]]);
  assert.deepEqual(androidTasks(androidFacts('android { defaultConfig { applicationId "a.b" } }')), ['assembleDebug', 'assembleRelease']);
});

test('iOS: bundle ids sem alvos de teste, schemes compartilhados e gerenciador de dependências', () => {
  const pbx = 'PRODUCT_BUNDLE_IDENTIFIER = com.acme.app;\nPRODUCT_BUNDLE_IDENTIFIER = com.acme.appTests;\nIPHONEOS_DEPLOYMENT_TARGET = 14.0;';
  const files = ['ios/App/Podfile', 'ios/App/App.xcodeproj/xcshareddata/xcschemes/App.xcscheme', 'ios/App/App.xcodeproj/xcshareddata/xcschemes/App DSV.xcscheme'];
  assert.deepEqual(iosFacts(pbx, files), { bundleIds: ['com.acme.app'], deploymentTarget: '14.0', schemes: ['App', 'App DSV'], dependencies: 'cocoapods' });
  assert.equal(iosFacts('', ['ios/App/CapApp-SPM/Package.swift']).dependencies, 'swift-package-manager');
});
