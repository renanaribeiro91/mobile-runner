import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chmod, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { fixture } from '../../../../../support/core/helpers.mjs';
import { androidAdbTargets } from '../../../../../../src/contexts/devices/infrastructure/android/adb/adb-devices.mjs';
import { bootPatience } from '../../../../../../src/contexts/devices/infrastructure/android/emulator/emulator-boot.mjs';
import { connectedPhones, listTargets } from '../../../../../../src/contexts/devices/infrastructure/inventory/list/device-targets.mjs';
import { ensureTarget } from '../../../../../../src/contexts/devices/infrastructure/inventory/virtual/device-power.mjs';
import { parseAdbDevices } from '../../../../../../src/contexts/devices/infrastructure/android/adb/android.mjs';
import { managedAndroidSdk } from '../../../../../../src/contexts/toolchain/infrastructure/environment/tools/toolchains.mjs';

const script = async (file, body) => { await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, `#!/bin/sh\n${body}\n`); await chmod(file, 0o755); };

test('o aparelho virtual sobe com o emulator do SDK que tem a imagem, sem tocar no SDK da pessoa', async t => {
  // O teste grava no SDK gerenciado do Runner: sem MR_DATA_DIR isolado ele sobrescreveria o emulator real (use `npm test`).
  assert.ok(process.env.MR_DATA_DIR && managedAndroidSdk.startsWith(await realpath(process.env.MR_DATA_DIR)), 'MR_DATA_DIR isolado é obrigatório');
  const root = await fixture(t);
  const own = path.join(root, 'own'), avdHome = path.join(root, 'avd'), record = path.join(root, 'record'), launched = path.join(root, 'launched');
  const sysdir = 'system-images/android-36/google_apis/arm64-v8a/';
  const arm = process.platform === 'darwin' ? execFileSync('sysctl', ['-n', 'hw.optional.arm64']).toString().trim() === '1' : process.arch === 'arm64';
  const abi = arm ? 'arm64-v8a' : 'x86_64';
  await mkdir(path.join(avdHome, 'mobile-runner-36.avd'), { recursive: true });
  await writeFile(path.join(avdHome, 'mobile-runner-36.avd/config.ini'), `abi.type=${abi}\nimage.sysdir.1=${sysdir}\n`);
  await mkdir(path.join(managedAndroidSdk, sysdir), { recursive: true });
  await script(path.join(own, 'platform-tools/adb'), `case "$*" in
  devices*) echo "List of devices attached"; [ -f ${launched} ] && printf 'emulator-5554\\tdevice\\n';;
  *getprop*sys.boot_completed*) echo 1;;
  *getprop*qemu.avd_name*) echo mobile-runner-36;;
esac
exit 0`);
  await script(path.join(managedAndroidSdk, 'emulator/emulator'), `case "$1" in
  -list-avds) echo mobile-runner-36;;
  *) echo "$@" > ${record}; echo "$ANDROID_SDK_ROOT" >> ${record}; touch ${launched}; exec sleep 5;;
esac`);
  const saved = { ANDROID_HOME: process.env.ANDROID_HOME, ANDROID_AVD_HOME: process.env.ANDROID_AVD_HOME };
  process.env.ANDROID_HOME = own; process.env.ANDROID_AVD_HOME = avdHome;
  t.after(() => { for (const [key, value] of Object.entries(saved)) value === undefined ? delete process.env[key] : process.env[key] = value; });
  const target = await ensureTarget('android', 'avd:mobile-runner-36', { idleMs: 20000 });
  assert.equal(target.id, 'emulator-5554');
  assert.equal(target.booted, true, 'foi o Runner que ligou');
  const [argv, sdk] = (await readFile(record, 'utf8')).trim().split('\n');
  assert.match(argv, /^-avd mobile-runner-36 /);
  assert.equal(sdk, managedAndroidSdk);
});

test('parar no meio do boot desliga o emulador que o Runner ligou, e o aparelho que já estava ligado nunca é marcado como do Runner', async t => {
  const root = await fixture(t), own = path.join(root, 'own'), avdHome = path.join(root, 'avd'), calls = path.join(root, 'calls'), launched = path.join(root, 'launched');
  await mkdir(avdHome, { recursive: true });
  await script(path.join(own, 'platform-tools/adb'), `echo "$*" >> ${calls}
case "$*" in
  devices*) echo "List of devices attached"; [ -f ${launched} ] && printf 'emulator-5554\\tdevice\\n';;
  *getprop*qemu.avd_name*) echo meu-aparelho;;
  *getprop*sys.boot_completed*) echo 0;;
esac
exit 0`);
  await script(path.join(own, 'emulator/emulator'), `touch ${launched}; exec sleep 30`);
  const saved = { ANDROID_HOME: process.env.ANDROID_HOME, ANDROID_AVD_HOME: process.env.ANDROID_AVD_HOME };
  process.env.ANDROID_HOME = own; process.env.ANDROID_AVD_HOME = avdHome;
  t.after(() => { for (const [key, value] of Object.entries(saved)) value === undefined ? delete process.env[key] : process.env[key] = value; });
  const virtual = { id: 'avd:meu-aparelho', name: 'meu-aparelho', state: 'BOOTABLE', physical: false, sdk: own };
  const stop = new AbortController();
  const booting = ensureTarget('android', 'avd:meu-aparelho', { list: async () => [virtual], signal: stop.signal, idleMs: 20000 });
  for (let tries = 0; tries < 100 && !(await readFile(calls, 'utf8').catch(() => '')).includes('getprop sys.boot_completed'); tries++) await new Promise(resolve => setTimeout(resolve, 100));
  stop.abort();
  await assert.rejects(booting);
  assert.match(await readFile(calls, 'utf8'), /-s emulator-5554 emu kill/, 'o emulador que o Runner ligou foi desligado');
  const running = await ensureTarget('android', 'emulator-5554', { list: async () => [{ ...virtual, state: 'ATTACHED', id: 'emulator-5554' }] });
  assert.equal(running.booted, undefined, 'o que já estava ligado fica como estava');
});

test('um aparelho virtual sem imagem em nenhum SDK não liga', async t => {
  const root = await fixture(t);
  const own = path.join(root, 'own'), avdHome = path.join(root, 'avd');
  const arm = process.platform === 'darwin' ? execFileSync('sysctl', ['-n', 'hw.optional.arm64']).toString().trim() === '1' : process.arch === 'arm64';
  await mkdir(path.join(avdHome, 'gone.avd'), { recursive: true });
  await writeFile(path.join(avdHome, 'gone.avd/config.ini'), `abi.type=${arm ? 'arm64-v8a' : 'x86_64'}\nimage.sysdir.1=system-images/android-36/google_apis/x/\n`);
  await script(path.join(own, 'platform-tools/adb'), 'echo "List of devices attached"');
  await script(path.join(own, 'emulator/emulator'), 'echo gone');
  const saved = { ANDROID_HOME: process.env.ANDROID_HOME, ANDROID_AVD_HOME: process.env.ANDROID_AVD_HOME };
  process.env.ANDROID_HOME = own; process.env.ANDROID_AVD_HOME = avdHome;
  t.after(() => { for (const [key, value] of Object.entries(saved)) value === undefined ? delete process.env[key] : process.env[key] = value; });
  await assert.rejects(ensureTarget('android', 'avd:gone'), { code: 'AVD_IMAGE_MISSING' });
});

const adbFixture = async (t, body) => {
  const root = await fixture(t), own = path.join(root, 'own'), avdHome = path.join(root, 'avd');
  await mkdir(avdHome, { recursive: true });
  await script(path.join(own, 'platform-tools/adb'), body(root));
  await script(path.join(own, 'emulator/emulator'), 'exit 0');
  const saved = { ANDROID_HOME: process.env.ANDROID_HOME, ANDROID_AVD_HOME: process.env.ANDROID_AVD_HOME };
  process.env.ANDROID_HOME = own; process.env.ANDROID_AVD_HOME = avdHome;
  t.after(() => { for (const [key, value] of Object.entries(saved)) value === undefined ? delete process.env[key] : process.env[key] = value; });
  return root;
};

test('aparelho offline no adb: o servidor adb reinicia uma vez e o aparelho é usado', async t => {
  await adbFixture(t, root => `case "$*" in
  kill-server) touch ${root}/killed;;
  devices*) echo "List of devices attached"; if [ -f ${root}/killed ]; then printf 'R58M\\tdevice\\n'; else printf 'R58M\\toffline\\n'; fi;;
  *shell*pm*list*users*) exit 1;;
esac
exit 0`);
  const repairs = [];
  const target = await ensureTarget('android', 'R58M', { onRepair: action => repairs.push(action) });
  assert.equal(target.id, 'R58M');
  assert.equal(repairs.length, 1);
});

test('aparelho offline com outro aparelho usando adb reverse: o servidor adb não reinicia, para não derrubar as rotas', async t => {
  const root = await adbFixture(t, root => `case "$*" in
  kill-server) touch ${root}/killed;;
  devices*) echo "List of devices attached"; printf 'R58M\\toffline\\nR59N\\tdevice\\n';;
  *R59N*reverse*--list*) echo "host-19 tcp:4200 tcp:4200";;
esac
exit 0`);
  await assert.rejects(ensureTarget('android', 'R58M'), { code: 'DEVICE_UNREACHABLE' });
  await assert.rejects(readFile(path.join(root, 'killed')), { code: 'ENOENT' });
});

test('aparelho não autorizado no adb pede a autorização no aparelho, sem reiniciar nada', async t => {
  const root = await adbFixture(t, root => `case "$*" in
  kill-server) touch ${root}/killed;;
  devices*) echo "List of devices attached"; printf 'R58M\\tunauthorized\\n';;
esac
exit 0`);
  await assert.rejects(ensureTarget('android', 'R58M'), { code: 'DEVICE_NOT_READY' });
  await assert.rejects(readFile(path.join(root, 'killed')), { code: 'ENOENT' });
});

const phone = state => ({ id: 'iphone:00008110-001A2B3C4D5E', name: 'iPhone de teste', state, physical: true });

test('iPhone físico pareado e alcançável é devolvido, sem tentar ligá-lo como simulador', async () => {
  const target = await ensureTarget('ios', phone('ATTACHED').id, { list: async () => [phone('ATTACHED')] });
  assert.equal(target.id, phone('x').id);
});

test('iPhone físico desconectado é recusado como o Android offline, não depois do build', async () => {
  await assert.rejects(ensureTarget('ios', phone('x').id, { list: async () => [phone('DISCONNECTED')] }), { code: 'DEVICE_UNREACHABLE' });
});

test('iPhone físico inalcançável é recusado com causa e ação, sem simctl boot', async () => {
  await assert.rejects(ensureTarget('ios', phone('x').id, { list: async () => [phone('UNAVAILABLE')] }), { code: 'DEVICE_UNREACHABLE' });
});

const ADB_LIST = `List of devices attached
R58M123                device usb:1-1 product:panther model:Pixel_7_Pro device:panther transport_id:3
RF8N9                  unauthorized usb:1-2 transport_id:4
0123ABC                offline usb:1-3 product:x model:SM_G991B device:x transport_id:5
emulator-5554          device product:sdk model:sdk_gphone64_arm64 device:emu transport_id:1
emulator-5556          offline transport_id:2
`;

test('celular Android conectado é físico, tem o modelo como nome e o que o adb recusa aparece com estado próprio', () => {
  assert.deepEqual(androidAdbTargets(parseAdbDevices(ADB_LIST)), [
    { id: 'R58M123', name: 'Pixel 7 Pro', state: 'ATTACHED', physical: true, connection: 'usb' },
    { id: 'RF8N9', name: 'RF8N9', state: 'UNAUTHORIZED', physical: true, connection: 'usb' },
    { id: '0123ABC', name: 'SM G991B', state: 'OFFLINE', physical: true, connection: 'usb' },
    { id: 'emulator-5554', name: 'emulator-5554', state: 'ATTACHED' },
  ]);
  assert.equal(androidAdbTargets([{ id: 'adb-R58M123-abc._adb-tls-connect._tcp', model: 'Pixel 7 Pro', attached: true, state: 'device' }])[0].connection, 'wifi');
});

test('Automático escolhe o emulador ligado, nunca o celular conectado; o celular só quando escolhido', async t => {
  const root = await adbFixture(t, root => `case "$*" in
  "devices -l") cat ${root}/list;;
esac
exit 0`);
  await writeFile(path.join(root, 'list'), ADB_LIST);
  const listed = await listTargets('android');
  assert.deepEqual(listed.map(item => [item.id, item.state, Boolean(item.physical)]),
    [['R58M123', 'ATTACHED', true], ['RF8N9', 'UNAUTHORIZED', true], ['0123ABC', 'OFFLINE', true], ['emulator-5554', 'ATTACHED', false]]);
  assert.equal((await ensureTarget('android', undefined)).id, 'emulator-5554');
  assert.equal((await ensureTarget('android', 'R58M123')).id, 'R58M123');
  await assert.rejects(ensureTarget('android', 'RF8N9'), { code: 'DEVICE_NOT_READY' });
});

async function bootWith(t, adbBody, options) {
  assert.ok(process.env.MR_DATA_DIR && managedAndroidSdk.startsWith(await realpath(process.env.MR_DATA_DIR)), 'MR_DATA_DIR isolado é obrigatório');
  const root = await fixture(t);
  const own = path.join(root, 'own'), avdHome = path.join(root, 'avd'), launched = path.join(root, 'launched');
  const sysdir = 'system-images/android-36/google_apis/arm64-v8a/';
  const arm = process.platform === 'darwin' ? execFileSync('sysctl', ['-n', 'hw.optional.arm64']).toString().trim() === '1' : process.arch === 'arm64';
  await mkdir(path.join(avdHome, 'mobile-runner-36.avd'), { recursive: true });
  await writeFile(path.join(avdHome, 'mobile-runner-36.avd/config.ini'), `abi.type=${arm ? 'arm64-v8a' : 'x86_64'}\nimage.sysdir.1=${sysdir}\n`);
  await mkdir(path.join(managedAndroidSdk, sysdir), { recursive: true });
  await script(path.join(own, 'platform-tools/adb'), adbBody(launched));
  await script(path.join(managedAndroidSdk, 'emulator/emulator'), `case "$1" in\n  -list-avds) echo mobile-runner-36;;\n  *) touch ${launched}; exec sleep 20;;\nesac`);
  const saved = { ANDROID_HOME: process.env.ANDROID_HOME, ANDROID_AVD_HOME: process.env.ANDROID_AVD_HOME };
  process.env.ANDROID_HOME = own; process.env.ANDROID_AVD_HOME = avdHome;
  t.after(() => { for (const [key, value] of Object.entries(saved)) value === undefined ? delete process.env[key] : process.env[key] = value; });
  return ensureTarget('android', 'avd:mobile-runner-36', options);
}

test('o boot do emulador diz em que etapa parou: nunca apareceu no adb, ou apareceu e o sistema não terminou de ligar', async t => {
  await assert.rejects(bootWith(t, () => 'echo "List of devices attached"', { idleMs: 6000 }), error => { assert.equal(error.code, 'DEVICE_BOOT_TIMEOUT'); assert.equal(error.details.stage, 'start'); return true; });
  await assert.rejects(bootWith(t, launched => `case "$*" in\n  devices*) echo "List of devices attached"; [ -f ${launched} ] && printf 'emulator-5554\\tdevice\\n';;\n  *qemu.avd_name*) echo mobile-runner-36;;\n  *sys.boot_completed*) echo 0;;\nesac\nexit 0`, { idleMs: 2500 }),
    error => { assert.equal(error.code, 'DEVICE_BOOT_TIMEOUT'); assert.equal(error.details.stage, 'boot'); return true; });
});

test('cada etapa do boot renova o prazo: o total passa do prazo de silêncio sem estourar, parar numa etapa estoura', async () => {
  const patience = bootPatience(300);
  for (const stage of ['listed', 'boot', 'animation']) { await new Promise(resolve => setTimeout(resolve, 200)); assert.equal(patience.expired(), false); patience.progress(stage); }
  await new Promise(resolve => setTimeout(resolve, 450));
  assert.equal(patience.expired(), true);
  assert.equal(patience.timeout().details.stage, 'animation');
  patience.clear();
});

test('o boot tem teto total: etapas que se renovam para sempre ainda terminam', async () => {
  const patience = bootPatience(300, 350);
  for (const stage of ['listed', 'boot', 'animation', 'listed']) { await new Promise(resolve => setTimeout(resolve, 100)); patience.progress(stage); }
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.equal(patience.expired(), true);
  patience.clear();
});

test('com outro emulador subindo ao mesmo tempo, o aparelho virtual pedido é o que tem o seu nome, não o primeiro novo', async t => {
  assert.ok(process.env.MR_DATA_DIR && managedAndroidSdk.startsWith(await realpath(process.env.MR_DATA_DIR)), 'MR_DATA_DIR isolado é obrigatório');
  const root = await fixture(t);
  const own = path.join(root, 'own'), avdHome = path.join(root, 'avd'), launched = path.join(root, 'launched');
  const sysdir = 'system-images/android-36/google_apis/arm64-v8a/';
  const arm = process.platform === 'darwin' ? execFileSync('sysctl', ['-n', 'hw.optional.arm64']).toString().trim() === '1' : process.arch === 'arm64';
  await mkdir(path.join(avdHome, 'mobile-runner-36.avd'), { recursive: true });
  await writeFile(path.join(avdHome, 'mobile-runner-36.avd/config.ini'), `abi.type=${arm ? 'arm64-v8a' : 'x86_64'}\nimage.sysdir.1=${sysdir}\n`);
  await mkdir(path.join(managedAndroidSdk, sysdir), { recursive: true });
  await script(path.join(own, 'platform-tools/adb'), `case "$*" in
  devices*) echo "List of devices attached"; [ -f ${launched} ] && printf 'emulator-5554\\tdevice\\nemulator-5556\\tdevice\\n';;
  *emulator-5554*getprop*) echo other-avd;;
  *emulator-5556*getprop*qemu.avd_name*) echo mobile-runner-36;;
  *getprop*sys.boot_completed*) echo 1;;
esac
exit 0`);
  await script(path.join(managedAndroidSdk, 'emulator/emulator'), `case "$1" in
  -list-avds) echo mobile-runner-36;;
  *) touch ${launched}; exec sleep 5;;
esac`);
  const saved = { ANDROID_HOME: process.env.ANDROID_HOME, ANDROID_AVD_HOME: process.env.ANDROID_AVD_HOME };
  process.env.ANDROID_HOME = own; process.env.ANDROID_AVD_HOME = avdHome;
  t.after(() => { for (const [key, value] of Object.entries(saved)) value === undefined ? delete process.env[key] : process.env[key] = value; });
  assert.equal((await ensureTarget('android', 'avd:mobile-runner-36', { idleMs: 20000 })).id, 'emulator-5556');
});

test('os celulares ligados ao computador vêm sem emulador e sem procurar aparelhos virtuais', async t => {
  const root = await fixture(t), own = path.join(root, 'own'), touched = path.join(root, 'touched');
  await script(path.join(own, 'platform-tools/adb'), `case "$*" in
  devices*) echo "List of devices attached"; printf 'emulator-5554\\tdevice\n'; printf 'R5CT123\\tdevice usb:1-1 model:SM_S911B\n'; printf '192.168.0.12:5555\\tdevice model:Pixel_8\n';;
esac`);
  await script(path.join(own, 'emulator/emulator'), `touch ${touched}`);
  const saved = process.env.ANDROID_HOME;
  process.env.ANDROID_HOME = own;
  t.after(() => { if (saved === undefined) delete process.env.ANDROID_HOME; else process.env.ANDROID_HOME = saved; });
  const phones = await connectedPhones('android');
  assert.deepEqual(phones.map(phone => [phone.id, phone.connection]), [['R5CT123', 'usb'], ['192.168.0.12:5555', 'wifi']]);
  await assert.rejects(readFile(touched), { code: 'ENOENT' });
});
