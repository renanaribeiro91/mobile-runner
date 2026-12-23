import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../helpers.mjs';
import { chooseJdk } from '../../src/contexts/build/infrastructure/gradle-project.mjs';
import { forgetJdkChoices } from '../../src/contexts/toolchain/infrastructure/jdk.mjs';
import { javaBinary } from '../../src/contexts/toolchain/infrastructure/toolchains.mjs';

test('o JDK escolhido vale para a digestão e para o build da mesma sessão, até o Runner instalar um', async t => {
  const root = await fixture(t);
  const home = path.join(root, 'jdk');
  await mkdir(path.join(home, 'bin'), { recursive: true });
  await writeFile(javaBinary(home), '');
  await writeFile(path.join(home, 'release'), 'JAVA_VERSION="17.0.1"\n');
  const env = { JAVA_HOME: home };
  assert.equal((await chooseJdk(root, env)).major, 17);
  await writeFile(path.join(home, 'release'), 'JAVA_VERSION="21.0.1"\n');
  assert.equal((await chooseJdk(root, env)).major, 17, 'a segunda pergunta não refaz a busca');
  forgetJdkChoices();
  assert.equal((await chooseJdk(root, env)).major, 21);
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
  assert.equal((await chooseJdk(root, { OVERRIDE_JAVA_VERSION: '17' }, installed)).major, 17);
  const fallback = await chooseJdk(root, { OVERRIDE_JAVA_VERSION: '21' }, installed);
  assert.deepEqual([fallback.major, fallback.needed], [17, 21], 'trocar de branch para uma que pede 21 não reaproveita o 17 como se servisse');
  have.add(21);
  assert.equal((await chooseJdk(root, { OVERRIDE_JAVA_VERSION: '21' }, installed)).major, 21, 'o JDK 21 instalado à mão substitui a reserva');
});

test('o digest e o build usam o mesmo SDK: ANDROID_HOME velho que não existe não separa os dois', async t => {
  const { androidToolchain } = await import('../../src/contexts/build/infrastructure/gradle-project.mjs');
  const { nativeEnv } = await import('../../src/contexts/build/infrastructure/native-env.mjs');
  const root = await fixture(t), real = path.join(root, 'sdk');
  await mkdir(path.join(real, 'platforms/android-36'), { recursive: true });
  const jdk = path.join(root, 'jdk');
  await mkdir(path.join(jdk, 'bin'), { recursive: true });
  await writeFile(javaBinary(jdk), '');
  const env = { JAVA_HOME: jdk, ANDROID_HOME: path.join(root, 'velho'), ANDROID_SDK_ROOT: real };
  forgetJdkChoices();
  assert.equal((await androidToolchain(root, env)).sdk, real);
  assert.equal(nativeEnv({ nodePath: '/n/node', env }).ANDROID_HOME, real);
});

test('macOS: java_home que devolve outro JDK por não ter o pedido não vale; só o home com a versão certa', async t => {
  const { installedJdk } = await import('../../src/contexts/toolchain/infrastructure/jdk.mjs');
  const root = await fixture(t);
  const jdk21 = path.join(root, 'jdk21'), jdk11 = path.join(root, 'jdk11');
  for (const [dir, version] of [[jdk21, '21.0.2'], [jdk11, '11.0.22']]) { await mkdir(dir, { recursive: true }); await writeFile(path.join(dir, 'release'), `JAVA_VERSION="${version}"\n`); }
  const asked = [];
  const ask = answer => async args => { asked.push(args); return { stdout: `${answer}\n` }; };
  assert.equal(await installedJdk(11, { platform: 'darwin', ask: ask(jdk21) }), null, 'o padrão (21) não é o 11');
  assert.equal(await installedJdk(11, { platform: 'darwin', ask: ask(jdk11) }), jdk11);
  assert.deepEqual(asked[0], ['--failfast', '-v', '11']);
});
