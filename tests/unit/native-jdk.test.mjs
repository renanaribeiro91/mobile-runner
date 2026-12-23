import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { androidJavaMajor, javaMajorForAgp, requiredJavaMajor } from '../../src/contexts/build/infrastructure/gradle-project.mjs';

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
  for (const [files, expected] of cases) assert.equal(await androidJavaMajor(await projectWith(t, files)), expected, JSON.stringify(files));
});

test('OVERRIDE_JAVA_VERSION wins when it is an integer major', async t => {
  const work = await projectWith(t, { 'build.gradle': "classpath 'com.android.tools.build:gradle:8.2.1'" });
  assert.equal(await requiredJavaMajor(work, {}), 17);
  assert.equal(await requiredJavaMajor(work, { OVERRIDE_JAVA_VERSION: '11' }), 11);
  assert.equal(await requiredJavaMajor(work, { OVERRIDE_JAVA_VERSION: ' 21 ' }), 21);
  assert.equal(await requiredJavaMajor(work, { OVERRIDE_JAVA_VERSION: 'abc' }), 17);
  assert.equal(await requiredJavaMajor(work, { OVERRIDE_JAVA_VERSION: '17.0.1' }), 17);
});
