import test from 'node:test';
import assert from 'node:assert/strict';
import { androidProfiles, chooseAndroidUser, parseAndroidUsers } from '../../../../../../src/contexts/devices/infrastructure/android/app/android-profiles.mjs';
import { androidInstallFailure } from '../../../../../../src/contexts/devices/infrastructure/connection/failures/device-failures.mjs';

const listing = 'Users:\n\tUserInfo{0:Owner:4c13} running\n\tUserInfo{10:Trabalho:1030} running\n\tUserInfo{11:Parado:1020}\n\tUserInfo{12:Pausado:10b0} running\n';

test('pm list users is parsed into managed, paused and running users', () => {
  const users = parseAndroidUsers(listing);
  assert.deepEqual(users.map(user => [user.id, user.managed, user.paused, user.running]),
    [[0, false, false, true], [10, true, false, true], [11, true, false, false], [12, true, true, true]]);
  assert.deepEqual(parseAndroidUsers('Error: nothing'), []);
});

test('the personal profile is the default, as in Android Studio; the work profile only when chosen', () => {
  const users = parseAndroidUsers(listing.split('\n').slice(0, 3).join('\n'));
  assert.deepEqual(chooseAndroidUser(users), { id: 0, kind: 'personal', label: 'Perfil pessoal', running: true, hasWork: true });
  assert.equal(chooseAndroidUser(users, 'personal').id, 0);
  assert.equal(chooseAndroidUser(parseAndroidUsers('UserInfo{0:Owner:4c13} running')).hasWork, false, 'sem perfil de trabalho, a sessão não mostra perfil');
  assert.deepEqual(chooseAndroidUser(users, 'work'), { id: 10, kind: 'work', label: 'Perfil de trabalho', running: true, hasWork: true });
  assert.equal(chooseAndroidUser(users, '10').kind, 'work');
  assert.equal(chooseAndroidUser(parseAndroidUsers('UserInfo{0:Owner:4c13} running')).label, 'Perfil pessoal');
});

test('a missing or paused profile fails with a code the user can act on', () => {
  const personalOnly = parseAndroidUsers('UserInfo{0:Owner:4c13} running');
  assert.throws(() => chooseAndroidUser(personalOnly, 'work'), { code: 'ANDROID_PROFILE_NOT_FOUND', details: { profile: 'work' } });
  assert.throws(() => chooseAndroidUser(personalOnly, '99'), { code: 'ANDROID_PROFILE_NOT_FOUND', details: { profile: 'user' } });
  assert.throws(() => chooseAndroidUser(parseAndroidUsers(listing), '12'), { code: 'ANDROID_PROFILE_PAUSED' });
});

test('adb install output maps to managed-device failure codes', () => {
  const work = { kind: 'work' };
  const code = (stderr, profile) => androidInstallFailure({ stderr }, profile).code;
  assert.equal(code('Failure [INSTALL_FAILED_USER_RESTRICTED: Install canceled by user]', work), 'ANDROID_INSTALL_RESTRICTED');
  assert.equal(code('java.lang.SecurityException: DISALLOW_INSTALL_APPS'), 'ANDROID_INSTALL_RESTRICTED');
  assert.equal(code('Failure [INSTALL_FAILED_VERIFICATION_FAILURE]'), 'ANDROID_INSTALL_VERIFICATION');
  assert.equal(code('Exception occurred while executing: Requested user 10 is not started', work), 'ANDROID_PROFILE_NOT_RUNNING');
  assert.equal(code('Failure [INSTALL_FAILED_INSUFFICIENT_STORAGE]'), 'DEVICE_STORAGE_FULL');
  assert.equal(code('Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: Package signatures do not match]'), 'ANDROID_INSTALL_SIGNATURE_MISMATCH');
  assert.equal(code('Failure [INSTALL_FAILED_VERSION_DOWNGRADE]'), 'ANDROID_INSTALL_DOWNGRADE');
  assert.equal(code('Failure [INSTALL_FAILED_NO_MATCHING_ABIS: Failed to extract native libraries]'), 'ANDROID_INSTALL_NO_COMPATIBLE_ABI');
  assert.equal(code('Failure [INSTALL_FAILED_OLDER_SDK]'), 'APP_INSTALL_FAILED');
  assert.deepEqual(androidInstallFailure({ stderr: 'INSTALL_FAILED_USER_RESTRICTED' }, work).details, { profile: 'work' });
});

test('adb install leva -d: reinstalar uma versão mais antiga do app de teste não falha à toa', { skip: process.platform === 'win32' }, async t => {
  const { chmod, mkdir, mkdtemp, readFile, writeFile } = await import('node:fs/promises');
  const { default: os } = await import('node:os');
  const { default: path } = await import('node:path');
  const { installApp } = await import('../../../../../../src/contexts/devices/infrastructure/app/app-install.mjs');
  const sdk = await mkdtemp(path.join(os.tmpdir(), 'fake-sdk-'));
  const log = path.join(sdk, 'calls.log');
  await mkdir(path.join(sdk, 'platform-tools'));
  await writeFile(path.join(sdk, 'platform-tools', 'adb'), `#!/bin/sh\necho "$@" >> "${log}"\n`);
  await chmod(path.join(sdk, 'platform-tools', 'adb'), 0o755);
  const saved = process.env.ANDROID_HOME;
  process.env.ANDROID_HOME = sdk;
  t.after(() => { if (saved === undefined) delete process.env.ANDROID_HOME; else process.env.ANDROID_HOME = saved; });
  await installApp('android', 'R58M123', '/x/app.apk', 'br.com.exemplo.app');
  assert.match(await readFile(log, 'utf8'), /-s R58M123 install -r -t -d \/x\/app\.apk/);
});

test('Android 15: clone e espaço privado não são o perfil de trabalho nem o pessoal; nome com dois-pontos é lido inteiro', () => {
  const output = 'Users:\n\tUserInfo{0:Owner:4c13} running\n\tUserInfo{10:Trabalho: Empresa:1030} running\n\tUserInfo{11:Clone:1010} running\n\tUserInfo{12:Espaço privado:1090}\n';
  const users = parseAndroidUsers(output);
  assert.deepEqual(users.map(user => [user.id, user.name, user.managed, user.paused]), [[0, 'Owner', false, false], [10, 'Trabalho: Empresa', true, false], [11, 'Clone', false, false], [12, 'Espaço privado', false, true]]);
  assert.equal(chooseAndroidUser(users).id, 0, 'sem escolha, o pessoal, mesmo com perfil de trabalho');
  assert.equal(chooseAndroidUser(users, 'work').id, 10);
  assert.equal(chooseAndroidUser(users, 'personal').id, 0);
  const noWork = users.filter(user => !user.managed);
  assert.equal(chooseAndroidUser(noWork).id, 0, 'sem perfil de trabalho, o clone e o espaço privado nunca são escolhidos sozinhos');
  assert.throws(() => chooseAndroidUser(noWork, 'work'), { code: 'ANDROID_PROFILE_NOT_FOUND' });
  assert.deepEqual(androidProfiles(users).map(profile => profile.id), [0, 10]);
});

test('o app abre como pelo ícone do aparelho, para o Android não criar outra tela por cima quando a pessoa volta por ele', { skip: process.platform === 'win32' }, async t => {
  const { mkdir, readFile, writeFile } = await import('node:fs/promises');
  const { default: path } = await import('node:path');
  const { fixture } = await import('../../../../../support/core/helpers.mjs');
  const root = await fixture(t), calls = path.join(root, 'calls');
  await mkdir(path.join(root, 'platform-tools'));
  await writeFile(path.join(root, 'platform-tools/adb'), `#!/bin/sh
echo "$*" >> '${calls}'
case "$*" in
  *'pm list users'*) echo 'UserInfo{0:Pessoal:c13} running'; echo 'UserInfo{10:Trabalho:1030} running';;
  *resolve-activity*) echo 'br.com.exemplo.app/.Principal';;
  *pidof*) echo 4321;;
esac
`, { mode: 0o755 });
  const saved = process.env.ANDROID_HOME;
  process.env.ANDROID_HOME = root;
  t.after(() => { saved === undefined ? delete process.env.ANDROID_HOME : process.env.ANDROID_HOME = saved; });
  const { launchApp } = await import('../../../../../../src/contexts/devices/infrastructure/app/app-launch.mjs');
  for (const [androidUser, id] of [['personal', 0], ['work', 10]]) {
    await writeFile(calls, '');
    await launchApp('android', 'R58M123', 'br.com.exemplo.app', { androidUser });
    const start = (await readFile(calls, 'utf8')).split('\n').find(line => line.includes('am start'));
    assert.equal(start, `-s R58M123 shell am start --user ${id} -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n br.com.exemplo.app/.Principal`);
  }
});
