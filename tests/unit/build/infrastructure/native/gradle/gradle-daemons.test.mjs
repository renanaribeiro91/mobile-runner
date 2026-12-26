import test from 'node:test';
import assert from 'node:assert/strict';
import { gradleDaemonPids } from '../../../../../../src/contexts/build/infrastructure/native/gradle/gradle-daemons.mjs';

const table = [
  '  411 /usr/bin/login -pf renans',
  ' 5120 /jdk/bin/java -Xmx2g --add-opens=java.base/java.util=ALL-UNNAMED org.gradle.launcher.daemon.bootstrap.GradleDaemon 8.11.1',
  '31337 /jdk/bin/java -cp gradle-launcher.jar org.gradle.launcher.GradleMain assembleDebug',
  '77001 /jdk/bin/java org.gradle.launcher.daemon.bootstrap.GradleDaemon 8.7',
  '',
].join('\n');

test('acha só os daemons do Gradle na lista de processos, não o cliente nem outros programas', async () => {
  assert.deepEqual([...await gradleDaemonPids({ platform: 'darwin', list: async () => table })].sort(), [5120, 77001]);
  assert.deepEqual([...await gradleDaemonPids({ platform: 'win32', list: async () => '4242 java.exe org.gradle.launcher.daemon.bootstrap.GradleDaemon 8.11\r\n9 cmd.exe\r\n' })], [4242]);
});

test('sem conseguir listar os processos, não há daemon a lembrar (nunca derruba o build)', async () => {
  assert.equal((await gradleDaemonPids({ list: async () => { throw new Error('ps ausente'); } })).size, 0);
});
