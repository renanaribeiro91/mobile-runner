import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { javaMajorForAgp, javaRequirement } from '../../../../../src/contexts/build/domain/versions/java-requirement.mjs';
import { requiredJava } from '../../../../../src/contexts/build/infrastructure/native/projects/java-requirement.mjs';

const requiredMajor = async (work, env) => (await requiredJava(work, env)).major;

test('AGP version maps to the Java major Appflow documents', () => {
  const table = { '4.2.2': 8, '6.9.1': 8, '7.0.0': 11, '7.4.2': 11, '8.0.0': 17, '8.7.1': 17, '8.7.2': 21, '8.9.0': 21, '9.0.0': 21, '8.5.0-rc01': 17, '': 21, nope: 21 };
  for (const [version, major] of Object.entries(table)) assert.equal(javaMajorForAgp(version), major, version);
  assert.equal(javaMajorForAgp(null), 21);
  assert.equal(javaMajorForAgp(undefined), 21);
});

async function projectWith(t, files) {
  const work = await mkdtemp(path.join(tmpdir(), 'mr-jdk-'));
  t.after(() => rm(work, { recursive: true, force: true }));
  for (const [file, content] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(work, 'android', file)), { recursive: true });
    await writeFile(path.join(work, 'android', file), content);
  }
  return work;
}

test('reads the AGP version from every supported Gradle layout', async t => {
  const cases = [
    [{ 'build.gradle': "buildscript { dependencies { classpath 'com.android.tools.build:gradle:7.4.2' } }" }, 11],
    [{ 'build.gradle': 'buildscript { dependencies { classpath "com.android.tools.build:gradle:8.2.1" } }' }, 17],
    [{ 'build.gradle': "buildscript { ext { agpVersion = '7.2.0' } dependencies { classpath \"com.android.tools.build:gradle:$agpVersion\" } }" }, 11],
    [{ 'build.gradle': 'buildscript { dependencies { classpath "com.android.tools.build:gradle:${agpVersion}" } }\nagpVersion = "8.7.2"' }, 21],
    [{ 'build.gradle.kts': 'buildscript { dependencies { classpath("com.android.tools.build:gradle:8.1.0") } }' }, 17],
    [{ 'settings.gradle.kts': 'plugins { id("com.android.application") version "8.7.2" apply false }' }, 21],
    [{ 'settings.gradle': "plugins { id 'com.android.application' version '8.3.0' apply false }" }, 17],
    [{ 'gradle/libs.versions.toml': '[versions]\nagp = "7.3.1"\n' }, 11],
    [{}, 21],
  ];
  for (const [files, expected] of cases) assert.equal(await requiredMajor(await projectWith(t, files)), expected, JSON.stringify(files));
});

test('OVERRIDE_JAVA_VERSION wins when it is an integer major', async t => {
  const work = await projectWith(t, { 'build.gradle': "classpath 'com.android.tools.build:gradle:8.2.1'" });
  assert.equal(await requiredMajor(work, {}), 17);
  assert.equal(await requiredMajor(work, { OVERRIDE_JAVA_VERSION: '11' }), 11);
  assert.equal(await requiredMajor(work, { OVERRIDE_JAVA_VERSION: ' 21 ' }), 21);
  assert.equal(await requiredMajor(work, { OVERRIDE_JAVA_VERSION: 'abc' }), 17);
  assert.equal(await requiredMajor(work, { OVERRIDE_JAVA_VERSION: '17.0.1' }), 17);
});

const wrapper = version => ({ 'android/gradle/wrapper/gradle-wrapper.properties': `distributionUrl=https\\://services.gradle.org/distributions/gradle-${version}-all.zip` });
const agp = version => ({ 'android/build.gradle': `classpath 'com.android.tools.build:gradle:${version}'` });

test('o Java pedido vem do projeto inteiro: o que ele declara sobe o mínimo e o Gradle dele diz até onde vai', () => {
  const cases = [
    ['plugin 8.2 pede 17 e o Gradle 8.2 não roda com 21', { ...agp('8.2.1'), ...wrapper('8.2.1') }, { major: 17, max: 17 }],
    ['código declara Java 21 com plugin que aceitaria 17', { ...agp('8.5.0'), ...wrapper('8.7'), 'android/app/capacitor.build.gradle': 'compileOptions { sourceCompatibility JavaVersion.VERSION_21 }' }, { major: 21, max: 21 }],
    ['Java 25 declarado num Gradle que o roda', { ...agp('9.1.0'), ...wrapper('9.3.1'), 'android/app/build.gradle.kts': 'kotlin { jvmToolchain(25) }' }, { major: 25, max: 25 }],
    ['toolchain 25 num Gradle que não roda com 25: quem inicia o Gradle é o 21', { ...agp('8.9.0'), ...wrapper('8.11.1'), 'android/app/build.gradle': 'java { toolchain { languageVersion = JavaLanguageVersion.of(25) } }' }, { major: 21, max: 21 }],
    ['projeto antigo', { ...agp('4.2.2'), ...wrapper('6.7.1') }, { major: 8, max: 11 }],
    ['versão em comentário não conta', { ...agp('8.2.1'), ...wrapper('8.7'), 'android/app/build.gradle': '// VERSION_21\n/* jvmToolchain(25) */\nsourceCompatibility JavaVersion.VERSION_1_8' }, { major: 17, max: 21 }],
    ['versão do plugin numa variável de outro arquivo', { 'android/build.gradle': 'classpath "com.android.tools.build:gradle:$rootProject.ext.agpVersion"', 'android/variables.gradle': "ext { agpVersion = '7.4.2' }", ...wrapper('7.5') }, { major: 11, max: 17 }],
    ['android/ fora do Git: vale o Capacitor do projeto', { 'package.json': '{"dependencies":{"@capacitor/core":"^6.1.0"}}' }, { major: 17, max: 17 }],
    ['sem pista nenhuma', {}, { major: 21, max: 21 }],
  ];
  for (const [name, files, expected] of cases) assert.deepEqual(javaRequirement(files), expected, name);
});
