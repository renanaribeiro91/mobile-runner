import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../support/core/helpers.mjs';
import { nativeInputsDigest } from '../../../../../src/contexts/build/infrastructure/artifacts/native-inputs.mjs';

async function project(t, files = {}) {
  const work = await fixture(t);
  const all = { 'package.json': '{"name":"app"}', 'package-lock.json': '{"lockfileVersion":3}', 'capacitor.config.json': '{"appId":"br.com.exemplo.app"}',
    'ios/App/Podfile': "platform :ios, '15.0'", 'ios/App/Podfile.lock': 'PODS: []', 'ios/App/App/Info.plist': '<plist/>', 'ios/App/App/public/index.html': '<html>web</html>',
    'ios/App/Pods/Manifest.lock': 'pods', ...files };
  for (const [name, text] of Object.entries(all)) { await mkdir(path.dirname(path.join(work, name)), { recursive: true }); await writeFile(path.join(work, name), text); }
  return work;
}
const base = work => ({ work, platform: 'ios', live: true, version: 'a'.repeat(64), steps: { steps: [['npm', 'run', 'build']] }, env: { API_URL: 'https://api.exemplo.com', MR_SESSION_ID: 'um' }, volatileEnv: ['MR_SESSION_ID'], toolchain: async () => 'Xcode 26.0 Build 17A324' });
const digestOf = async (work, change = {}) => (await nativeInputsDigest({ ...base(work), ...change })).digest;

test('mesmo código nativo, variáveis e Xcode dão a mesma chave, mesmo com a versão do código e a sessão diferentes', async t => {
  const work = await project(t);
  const first = await nativeInputsDigest(base(work));
  assert.equal(first.byNative, true);
  assert.equal(await digestOf(work, { version: 'b'.repeat(64), env: { API_URL: 'https://api.exemplo.com', MR_SESSION_ID: 'dois' } }), first.digest);
});

test('mudou ios/ ou o Podfile.lock: chave nova; a pasta de web copiada e o Pods gerados não contam', async t => {
  const work = await project(t);
  const before = await digestOf(work);
  await writeFile(path.join(work, 'ios/App/App/public/index.html'), '<html>outra web</html>');
  await writeFile(path.join(work, 'ios/App/Pods/Manifest.lock'), 'outros pods');
  assert.equal(await digestOf(work), before);
  await writeFile(path.join(work, 'ios/App/App/Info.plist'), '<plist version="2"/>');
  const edited = await digestOf(work);
  assert.notEqual(edited, before);
  await writeFile(path.join(work, 'ios/App/Podfile.lock'), 'PODS: [Firebase]');
  assert.notEqual(await digestOf(work), edited);
});

test('Xcode, variável do build, plugin do lockfile ou configuração do Capacitor diferentes: chave nova', async t => {
  const work = await project(t);
  const before = await digestOf(work);
  assert.notEqual(await digestOf(work, { toolchain: async () => 'Xcode 26.1 Build 17B100' }), before);
  assert.notEqual(await digestOf(work, { env: { API_URL: 'https://outra.exemplo.com', MR_SESSION_ID: 'um' } }), before);
  await writeFile(path.join(work, 'package-lock.json'), '{"lockfileVersion":3,"packages":{"node_modules/plugin":{}}}');
  assert.notEqual(await digestOf(work), before);
  const afterLock = await digestOf(work);
  await writeFile(path.join(work, 'capacitor.config.json'), '{"appId":"br.com.exemplo.outro"}');
  assert.notEqual(await digestOf(work), afterLock);
});

test('sem Live Reload o app carrega a web: a versão do código entra na chave; sem pasta nativa ou Xcode conhecido também', async t => {
  const work = await project(t);
  const packaged = { live: false };
  assert.equal((await nativeInputsDigest({ ...base(work), ...packaged })).byNative, false);
  assert.notEqual(await digestOf(work, { ...packaged, version: 'b'.repeat(64) }), await digestOf(work, packaged));
  assert.equal((await nativeInputsDigest({ ...base(work), toolchain: async () => null })).byNative, false);
  const empty = await fixture(t);
  await writeFile(path.join(empty, 'package.json'), '{}');
  const noNative = await nativeInputsDigest(base(empty));
  assert.equal(noNative.byNative, false);
  assert.notEqual((await nativeInputsDigest({ ...base(empty), version: 'c'.repeat(64) })).digest, noNative.digest);
});

test('Android: pasta android e wrapper do Gradle contam; build/ e a web copiada não', async t => {
  const work = await project(t, { 'android/gradle/wrapper/gradle-wrapper.properties': 'distributionUrl=gradle-8.5', 'android/app/build.gradle': 'android {}', 'android/app/src/main/assets/public/index.html': 'web', 'android/app/build/outputs/app.apk': 'binario' });
  const android = { platform: 'android', toolchain: async () => 21 };
  const before = await digestOf(work, android);
  await writeFile(path.join(work, 'android/app/build/outputs/app.apk'), 'outro binario');
  await writeFile(path.join(work, 'android/app/src/main/assets/public/index.html'), 'outra web');
  assert.equal(await digestOf(work, android), before);
  await writeFile(path.join(work, 'android/gradle/wrapper/gradle-wrapper.properties'), 'distributionUrl=gradle-8.9');
  assert.notEqual(await digestOf(work, android), before);
  assert.notEqual(await digestOf(work, { ...android, toolchain: async () => 17 }), before);
});

test('o Android compilado por outro JDK ou outras build-tools não é reaproveitado', async t => {
  const { javaBinary } = await import('../../../../../src/contexts/toolchain/infrastructure/environment/tools/toolchains.mjs');
  const { androidToolchain } = await import('../../../../../src/contexts/build/infrastructure/native/projects/java-requirement.mjs');
  const root = await fixture(t);
  const work = path.join(root, 'app'), jdk = path.join(root, 'jdk'), sdk = path.join(root, 'sdk');
  await mkdir(path.join(work, 'android/app'), { recursive: true });
  await writeFile(path.join(work, 'android/app/build.gradle'), 'android {}');
  await mkdir(path.join(jdk, 'bin'), { recursive: true });
  await writeFile(javaBinary(jdk), '');
  await mkdir(path.join(sdk, 'build-tools/34.0.0'), { recursive: true });
  await writeFile(path.join(jdk, 'release'), 'JAVA_VERSION="21.0.4"\n');
  const env = { JAVA_HOME: jdk, ANDROID_HOME: sdk };
  const digest = async () => (await nativeInputsDigest({ work, platform: 'android', live: true, version: 'v', steps: null, env, toolchain: () => androidToolchain(work, env, { install: async () => null }) }));
  const first = await digest();
  assert.equal(first.byNative, true);
  assert.equal((await digest()).digest, first.digest, 'nada mudou: reaproveita');
  await writeFile(path.join(jdk, 'release'), 'JAVA_VERSION="21.0.6"\n');
  const jdkChanged = await digest();
  assert.notEqual(jdkChanged.digest, first.digest, 'JDK atualizado');
  await mkdir(path.join(sdk, 'build-tools/35.0.0'), { recursive: true });
  assert.notEqual((await digest()).digest, jdkChanged.digest, 'build-tools novas');
});

test('arquivo ou pasta do projeto atrás de um link conta: mudar o conteúdo ou o destino dá chave nova; link em círculo não trava', { skip: process.platform === 'win32' }, async t => {
  const work = await project(t, { 'shared/icon.txt': 'um', 'shared/strings/pt.txt': 'olá', 'other.txt': 'um' });
  const plain = await digestOf(work);
  await symlink('../../../shared/icon.txt', path.join(work, 'ios/App/App/icon.txt'));
  await symlink('../../../shared/strings', path.join(work, 'ios/App/App/strings'));
  await symlink('..', path.join(work, 'ios/App/App/volta'));
  const linked = await digestOf(work);
  assert.notEqual(linked, plain);
  assert.equal(await digestOf(work), linked);
  await writeFile(path.join(work, 'shared/icon.txt'), 'dois');
  const file = await digestOf(work);
  assert.notEqual(file, linked);
  await writeFile(path.join(work, 'shared/strings/pt.txt'), 'oi');
  const folder = await digestOf(work);
  assert.notEqual(folder, file);
  await writeFile(path.join(work, 'shared/icon.txt'), 'um');
  const before = await digestOf(work);
  await rm(path.join(work, 'ios/App/App/icon.txt'));
  await symlink('../../../other.txt', path.join(work, 'ios/App/App/icon.txt'));
  assert.notEqual(await digestOf(work), before);
});
