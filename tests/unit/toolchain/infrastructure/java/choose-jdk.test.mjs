import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../support/core/helpers.mjs';
import { chooseJdk } from '../../../../../src/contexts/build/infrastructure/native/projects/java-requirement.mjs';
import { forgetJdkChoices } from '../../../../../src/contexts/toolchain/infrastructure/java/jdk.mjs';
import { javaBinary } from '../../../../../src/contexts/toolchain/infrastructure/environment/tools/toolchains.mjs';

test('o JDK escolhido vale para a digestão e para o build da mesma sessão, até o Runner instalar um', async t => {
  const root = await fixture(t);
  const home = path.join(root, 'jdk');
  await mkdir(path.join(home, 'bin'), { recursive: true });
  await writeFile(javaBinary(home), '');
  await writeFile(path.join(home, 'release'), 'JAVA_VERSION="17.0.1"\n');
  const env = { JAVA_HOME: home, OVERRIDE_JAVA_VERSION: '17' }, none = { installed: async () => null };
  assert.equal((await chooseJdk(root, env, none)).major, 17);
  await writeFile(path.join(home, 'release'), 'JAVA_VERSION="21.0.1"\n');
  assert.equal((await chooseJdk(root, env, none)).major, 17, 'a segunda pergunta não refaz a busca');
  forgetJdkChoices();
  assert.equal((await chooseJdk(root, env, none)).major, 21);
});

test('o JDK escolhido depende do Java que o projeto pede; um JDK de reserva é procurado de novo e o instalado à mão passa a valer', async t => {
  const root = await fixture(t);
  const homes = {};
  for (const major of [17, 21]) {
    homes[major] = path.join(root, `jdk-${major}`);
    await mkdir(path.join(homes[major], 'bin'), { recursive: true });
    await writeFile(javaBinary(homes[major]), '');
  }
  forgetJdkChoices();
  const have = new Set([17]);
  const installed = async major => have.has(major) ? homes[major] : null;
  assert.equal((await chooseJdk(root, { OVERRIDE_JAVA_VERSION: '17' }, { installed })).major, 17);
  const fallback = await chooseJdk(root, { OVERRIDE_JAVA_VERSION: '21' }, { installed });
  assert.deepEqual([fallback.major, fallback.needed], [17, 21], 'trocar de branch para uma que pede 21 não reaproveita o 17 como se servisse');
  have.add(21);
  assert.equal((await chooseJdk(root, { OVERRIDE_JAVA_VERSION: '21' }, { installed })).major, 21, 'o JDK 21 instalado à mão substitui a reserva');
});

test('o digest e o build usam o mesmo SDK: ANDROID_HOME velho que não existe não separa os dois', async t => {
  const { androidToolchain } = await import('../../../../../src/contexts/build/infrastructure/native/projects/java-requirement.mjs');
  const { nativeEnv } = await import('../../../../../src/contexts/build/infrastructure/native/compile/build/native-env.mjs');
  const root = await fixture(t), real = path.join(root, 'sdk');
  await mkdir(path.join(real, 'platforms/android-36'), { recursive: true });
  const jdk = path.join(root, 'jdk');
  await mkdir(path.join(jdk, 'bin'), { recursive: true });
  await writeFile(javaBinary(jdk), '');
  const env = { JAVA_HOME: jdk, ANDROID_HOME: path.join(root, 'velho'), ANDROID_SDK_ROOT: real };
  forgetJdkChoices();
  assert.equal((await androidToolchain(root, env, { install: async () => null })).sdk, real);
  assert.equal(nativeEnv({ nodePath: '/n/node', env }).ANDROID_HOME, real);
});

test('macOS: java_home que devolve outro JDK por não ter o pedido não vale; só o home com a versão certa', async t => {
  const { installedJdk } = await import('../../../../../src/contexts/toolchain/infrastructure/java/jdk.mjs');
  const root = await fixture(t);
  const jdk21 = path.join(root, 'jdk21'), jdk11 = path.join(root, 'jdk11');
  for (const [dir, version] of [[jdk21, '21.0.2'], [jdk11, '11.0.22']]) { await mkdir(dir, { recursive: true }); await writeFile(path.join(dir, 'release'), `JAVA_VERSION="${version}"\n`); }
  const asked = [];
  const ask = answer => async args => { asked.push(args); return { stdout: `${answer}\n` }; };
  assert.equal(await installedJdk(11, { platform: 'darwin', ask: ask(jdk21), discover: async () => new Map() }), null, 'o padrão (21) não é o 11');
  assert.equal(await installedJdk(11, { platform: 'darwin', ask: ask(jdk11) }), jdk11);
  assert.deepEqual(asked[0], ['--failfast', '-v', '11']);
});

async function jdkAt(folder, version, { compiler = true } = {}) {
  await mkdir(path.join(folder, 'bin'), { recursive: true });
  await writeFile(javaBinary(folder), '');
  if (compiler) await writeFile(path.join(folder, 'bin', process.platform === 'win32' ? 'javac.exe' : 'javac'), '');
  await writeFile(path.join(folder, 'release'), `JAVA_VERSION="${version}"\n`);
  return folder;
}

test('dois projetos na mesma máquina, cada um com o seu Java: o JAVA_HOME que não serve a um não o derruba nem muda o do outro', async t => {
  const root = await fixture(t), novo = path.join(root, 'novo'), antigo = path.join(root, 'antigo');
  for (const [work, agp, gradle] of [[novo, '8.7.2', '8.11.1'], [antigo, '7.4.2', '7.5']]) {
    await mkdir(path.join(work, 'android/gradle/wrapper'), { recursive: true });
    await writeFile(path.join(work, 'android/build.gradle'), `classpath 'com.android.tools.build:gradle:${agp}'`);
    await writeFile(path.join(work, 'android/gradle/wrapper/gradle-wrapper.properties'), `distributionUrl=https\\://services.gradle.org/distributions/gradle-${gradle}-all.zip`);
  }
  const homes = { 17: await jdkAt(path.join(root, 'j17'), '17.0.9'), 21: await jdkAt(path.join(root, 'j21'), '21.0.2') };
  const env = Object.freeze({ JAVA_HOME: homes[17] }), brought = [];
  forgetJdkChoices();
  const have = new Set([17]);
  const deps = { installed: async major => have.has(major) ? homes[major] : null, install: async major => { brought.push(major); have.add(major); return homes[major]; } };
  assert.equal((await chooseJdk(antigo, env, deps)).major, 17, 'o 17 serve ao Gradle 7.5');
  assert.equal((await chooseJdk(novo, env, deps)).major, 21, 'o que falta é instalado para quem precisa');
  assert.equal((await chooseJdk(antigo, env, deps)).major, 17, 'e o outro continua com o dele');
  assert.deepEqual(brought, [21]);
});

test('sem rede para instalar, o build segue com o Java que há; um JAVA_HOME que não existe mais não conta', async t => {
  const root = await fixture(t), home = await jdkAt(path.join(root, 'j17'), '17.0.9');
  forgetJdkChoices();
  const choice = await chooseJdk(root, { JAVA_HOME: path.join(root, 'apagado'), OVERRIDE_JAVA_VERSION: '21' }, { installed: async major => major === 17 ? home : null, install: async () => null });
  assert.deepEqual([choice.home, choice.major, choice.needed], [home, 17, 21]);
});

test('os JDKs da máquina são achados onde cada sistema os guarda, sem iniciar Java; um JRE sem compilador não conta', async t => {
  const { discoverJdks, jdkPlaces } = await import('../../../../../src/contexts/toolchain/infrastructure/java/jdk-discovery.mjs');
  const root = await fixture(t), many = path.join(root, 'jvm');
  const jdk = await jdkAt(path.join(many, 'java-17'), '17.0.9');
  await jdkAt(path.join(many, 'jre-21'), '21.0.2', { compiler: false });
  const studio = await jdkAt(path.join(root, 'studio/jbr'), '25.0.1');
  const platform = process.platform === 'win32' ? 'win32' : 'linux';
  assert.deepEqual([...await discoverJdks({ platform, places: { many: [many, path.join(root, 'ausente')], one: [studio] } })], [[17, jdk], [25, studio]]);
  assert.ok(jdkPlaces({ platform: 'linux', home: '/h' }).many.includes('/usr/lib/jvm'));
  assert.ok(jdkPlaces({ platform: 'win32', home: 'C:\\h', env: { ProgramFiles: 'C:\\P' } }).many.some(folder => folder.includes('Eclipse Adoptium')));
});
