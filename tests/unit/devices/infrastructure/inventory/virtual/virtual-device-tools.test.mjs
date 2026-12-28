import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { fixture as workspace } from '../../../../../support/core/helpers.mjs';
import { createVirtualDevice, deleteVirtualDevice } from '../../../../../../src/contexts/devices/infrastructure/inventory/virtual/virtual-devices.mjs';
import { installedSystemImages } from '../../../../../../src/contexts/devices/infrastructure/inventory/virtual/virtual-device-tools.mjs';
import { virtualDeviceChoices } from '../../../../../../src/contexts/devices/infrastructure/inventory/virtual/virtual-device-choices.mjs';
import { openSimulatorWindow, simulatorWindowOpen } from '../../../../../../src/contexts/devices/infrastructure/ios/simulator/window/simulator.mjs';
import { updateStamp } from '../../../../../../src/contexts/devices/infrastructure/android/app/android-install.mjs';
import { avdHeadless, avdRunning } from '../../../../../../src/contexts/devices/infrastructure/android/emulator/avd.mjs';

const read = name => readFile(new URL(`../../../../../fixtures/virtual-devices/${name}`, import.meta.url), 'utf8');
const IMAGE = 'system-images;android-35;google_apis;arm64-v8a';
const IOS = 'com.apple.CoreSimulator.SimRuntime.iOS-26-5';
const PRO = 'com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro';

/** The programs of the Android side, answering as the real ones did on this machine; `calls` records what was run. */
async function androidTools({ images = [IMAGE], names = ['Team_Phone_arm64'], running = new Set(), calls = [], failCreate = false } = {}) {
  const listing = await read('avdmanager-list-device.txt');
  const tools = {
    calls, names,
    sdks: () => ['/sdk-own', '/sdk-runner'],
    abi: async () => 'arm64-v8a',
    images: async sdk => sdk === '/sdk-own' ? images : [],
    hasTool: () => true,
    avdmanager: async (sdk, args, input) => {
      calls.push({ sdk, args, input });
      if (args[0] === 'list') return listing;
      if (args[0] === 'create') { if (failCreate) throw new Error('avdmanager falhou'); tools.names.push(args[args.indexOf('--name') + 1]); return ''; }
      tools.names = tools.names.filter(name => name !== args[args.indexOf('--name') + 1]);
      return '';
    },
    avdNames: async () => tools.names,
    avdRunning: async name => running.has(name),
  };
  return tools;
}

test('Android: com sistema instalado oferece os modelos do avdmanager e só os sistemas que o emulador do mesmo SDK roda', async () => {
  const choices = await virtualDeviceChoices('android', await androidTools());
  assert.equal(choices.models.length, 70);
  assert.deepEqual(choices.systems, [{ id: IMAGE, name: 'Android 15 (API 35) · Google APIs' }]);
  assert.equal(choices.need, undefined);
  assert.ok(choices.models.every(model => model.systems.includes(IMAGE)));
});

test('Android sem sistema instalado: nada para criar e o que instalar vem dito, sem rodar o avdmanager', async () => {
  const tools = await androidTools({ images: [] });
  assert.deepEqual(await virtualDeviceChoices('android', tools), { models: [], systems: [], need: 'android-emulator' });
  assert.deepEqual(tools.calls, []);
  await assert.rejects(createVirtualDevice('android', { model: 'pixel_8', system: IMAGE }, tools), { code: 'DEVICE_MODEL_INVALID' });
});

test('Android sem as ferramentas (avdmanager ou emulador): também pede a instalação', async () => {
  const tools = { ...(await androidTools()), hasTool: (sdk, name) => name !== 'avdmanager' };
  assert.equal((await virtualDeviceChoices('android', tools)).need, 'android-emulator');
});

test('Android: o avdmanager que falha ao listar vira uma frase, e o que já é do Runner passa como está', async () => {
  const tools = { ...(await androidTools()), avdmanager: async () => { throw new Error('java quebrou'); } };
  await assert.rejects(virtualDeviceChoices('android', tools), { code: 'DEVICE_MODELS_FAILED' });
  const missing = { ...(await androidTools()), avdmanager: async () => { const { RunnerError } = await import('../../../../../../src/shared/domain/errors/errors.mjs'); throw new RunnerError('JDK_MISSING'); } };
  await assert.rejects(virtualDeviceChoices('android', missing), { code: 'JDK_MISSING' });
});

test('criar no Android: o avdmanager recebe nome, imagem e perfil, sem shell, e o aparelho criado volta com o id da lista', async () => {
  const tools = await androidTools();
  const created = await createVirtualDevice('android', { model: 'pixel_8', system: IMAGE }, tools);
  assert.deepEqual(created, { id: 'avd:mobile-runner-pixel_8-api35', name: 'mobile-runner-pixel_8-api35' });
  const create = tools.calls.find(call => call.args[0] === 'create');
  assert.deepEqual(create, { sdk: '/sdk-own', args: ['create', 'avd', '--name', 'mobile-runner-pixel_8-api35', '--package', IMAGE, '--device', 'pixel_8'], input: 'no\n' });
});

test('criar com nome que já existe: o segundo ganha número e o primeiro fica como está', async () => {
  const tools = await androidTools();
  const one = await createVirtualDevice('android', { model: 'pixel_8', system: IMAGE }, tools);
  const two = await createVirtualDevice('android', { model: 'pixel_8', system: IMAGE }, tools);
  assert.deepEqual([one.name, two.name], ['mobile-runner-pixel_8-api35', 'mobile-runner-pixel_8-api35-2']);
  assert.deepEqual(tools.names, ['Team_Phone_arm64', 'mobile-runner-pixel_8-api35', 'mobile-runner-pixel_8-api35-2']);
});

test('criar no Android com id que a lista não tem (janela velha, agente errando) é recusado sem tocar em nada', async () => {
  const tools = await androidTools();
  for (const choice of [{ model: 'pixel_99', system: IMAGE }, { model: 'pixel_8', system: 'system-images;android-30;google_apis;arm64-v8a' }, { model: '--help', system: IMAGE }]) {
    await assert.rejects(createVirtualDevice('android', choice, tools), { code: 'DEVICE_MODEL_INVALID' }, JSON.stringify(choice));
  }
  assert.equal(tools.calls.filter(call => call.args[0] === 'create').length, 0);
});

test('criar no Android: o avdmanager que falha, ou que não deixa o aparelho na lista, diz que não criou', async () => {
  await assert.rejects(createVirtualDevice('android', { model: 'pixel_8', system: IMAGE }, await androidTools({ failCreate: true })), { code: 'DEVICE_CREATE_FAILED' });
  const silent = { ...(await androidTools()), avdmanager: async (sdk, args) => (args[0] === 'list' ? read('avdmanager-list-device.txt') : '') };
  await assert.rejects(createVirtualDevice('android', { model: 'pixel_8', system: IMAGE }, silent), { code: 'DEVICE_CREATE_FAILED' });
});

test('apagar no Android: só o que o Runner criou e desligado; o aparelho da pessoa e o ligado ficam como estão', async () => {
  const tools = await androidTools({ running: new Set(['mobile-runner-pixel_8-api35']) });
  await createVirtualDevice('android', { model: 'pixel_8', system: IMAGE }, tools);
  await assert.rejects(deleteVirtualDevice('android', 'avd:Team_Phone_arm64', tools), { code: 'DEVICE_NOT_OWN' });
  await assert.rejects(deleteVirtualDevice('android', 'avd:mobile-runner-36', tools), { code: 'DEVICE_NOT_OWN' });
  await assert.rejects(deleteVirtualDevice('android', 'emulator-5554', tools), { code: 'DEVICE_NOT_OWN' });
  await assert.rejects(deleteVirtualDevice('android', 'avd:mobile-runner-pixel_8-api35', tools), { code: 'DEVICE_IN_USE' });
  await assert.rejects(deleteVirtualDevice('android', 'avd:mobile-runner-pixel_9-api35', tools), { code: 'DEVICE_UNREACHABLE' });
  assert.ok(tools.names.includes('mobile-runner-pixel_8-api35'));
  const off = await androidTools();
  await createVirtualDevice('android', { model: 'pixel_8', system: IMAGE }, off);
  assert.deepEqual(await deleteVirtualDevice('android', 'avd:mobile-runner-pixel_8-api35', off), { id: 'avd:mobile-runner-pixel_8-api35' });
  assert.deepEqual(off.names, ['Team_Phone_arm64']);
  assert.deepEqual(off.calls.find(call => call.args[0] === 'delete').args, ['delete', 'avd', '--name', 'mobile-runner-pixel_8-api35']);
});

/** The Apple side: the real devicetypes and runtimes of this machine; `devices` is what simctl list devices answers. */
async function simulatorTools({ devices = {}, calls = [], created = '11111111-2222-3333-4444-555555555555', runtimes } = {}) {
  const types = await read('simctl-devicetypes.json'), listed = runtimes ?? await read('simctl-runtimes.json');
  const profile = JSON.parse(await read('simctl-profile-iphone-17-pro.json'));
  return {
    calls,
    simctl: async args => {
      calls.push(args);
      if (args[0] === 'list' && args[1] === 'devicetypes') return types;
      if (args[0] === 'list' && args[1] === 'runtimes') return listed;
      if (args[0] === 'list' && args[1] === 'devices') return JSON.stringify({ devices });
      if (args[0] === 'create') return `${created}\n`;
      return '';
    },
    profile: async () => profile,
  };
}

test('iPhone: os modelos trazem o tamanho de tela da ferramenta e o sistema instalado', async () => {
  const choices = await virtualDeviceChoices('ios', await simulatorTools());
  assert.equal(choices.models.length, 65);
  assert.equal(choices.models[0].size, '402 × 874');
  assert.deepEqual(choices.systems, [{ id: IOS, name: 'iOS 26.5' }]);
});

test('iPhone sem sistema instalado: diz o que instalar e não cria', async () => {
  const tools = await simulatorTools({ runtimes: JSON.stringify({ runtimes: [] }) });
  assert.deepEqual(await virtualDeviceChoices('ios', tools), { models: [], systems: [], need: 'ios-simulator-runtime' });
  await assert.rejects(createVirtualDevice('ios', { model: PRO, system: IOS }, tools), { code: 'DEVICE_MODEL_INVALID' });
});

test('criar no iPhone: simctl create com o nome marcado, o modelo e o sistema; nome repetido ganha número', async () => {
  const calls = [];
  const first = await createVirtualDevice('ios', { model: PRO, system: IOS }, await simulatorTools({ calls }));
  assert.deepEqual(first, { id: '11111111-2222-3333-4444-555555555555', name: 'Mobile Runner - iPhone 17 Pro' });
  assert.deepEqual(calls.find(args => args[0] === 'create'), ['create', 'Mobile Runner - iPhone 17 Pro', PRO, IOS]);
  const again = await createVirtualDevice('ios', { model: PRO, system: IOS }, await simulatorTools({ devices: { [IOS]: [{ name: 'Mobile Runner - iPhone 17 Pro', udid: 'x' }, { name: 'Meu aparelho', udid: 'y' }] } }));
  assert.equal(again.name, 'Mobile Runner - iPhone 17 Pro 2');
});

test('criar no iPhone: modelo ou sistema fora da lista, ou resposta sem UDID, não criam nada', async () => {
  const calls = [];
  const tools = await simulatorTools({ calls });
  for (const choice of [{ model: 'com.apple.CoreSimulator.SimDeviceType.iPhone-1', system: IOS }, { model: PRO, system: 'com.apple.CoreSimulator.SimRuntime.iOS-1-0' }]) {
    await assert.rejects(createVirtualDevice('ios', choice, tools), { code: 'DEVICE_MODEL_INVALID' });
  }
  assert.equal(calls.filter(args => args[0] === 'create').length, 0);
  await assert.rejects(createVirtualDevice('ios', { model: PRO, system: IOS }, await simulatorTools({ created: 'erro' })), { code: 'DEVICE_CREATE_FAILED' });
  const failing = { ...(await simulatorTools()), simctl: async args => { if (args[0] === 'create') throw new Error('simctl falhou'); return (await simulatorTools()).simctl(args); } };
  await assert.rejects(createVirtualDevice('ios', { model: PRO, system: IOS }, failing), { code: 'DEVICE_CREATE_FAILED' });
});

test('apagar no iPhone: só o Simulador do Runner e desligado', async () => {
  const mine = 'AAAAAAAA-0000-0000-0000-000000000001', other = 'AAAAAAAA-0000-0000-0000-000000000002', booted = 'AAAAAAAA-0000-0000-0000-000000000003';
  const calls = [];
  const tools = await simulatorTools({ calls, devices: { [IOS]: [
    { name: 'Mobile Runner - iPhone 17 Pro', udid: mine, state: 'Shutdown' }, { name: 'iPhone-dev', udid: other, state: 'Shutdown' }, { name: 'Mobile Runner - iPhone 16', udid: booted, state: 'Booted' }] } });
  await assert.rejects(deleteVirtualDevice('ios', other, tools), { code: 'DEVICE_NOT_OWN' });
  await assert.rejects(deleteVirtualDevice('ios', booted, tools), { code: 'DEVICE_IN_USE' });
  await assert.rejects(deleteVirtualDevice('ios', 'AAAAAAAA-0000-0000-0000-00000000FFFF', tools), { code: 'DEVICE_UNREACHABLE' });
  await assert.rejects(deleteVirtualDevice('ios', 'avd:x', tools), { code: 'DEVICE_NOT_OWN' });
  assert.equal(calls.filter(args => args[0] === 'delete').length, 0);
  assert.deepEqual(await deleteVirtualDevice('ios', mine, tools), { id: mine });
  assert.deepEqual(calls.find(args => args[0] === 'delete'), ['delete', mine]);
});

test('sistemas instalados no SDK: uma pasta com package.xml por pacote, só google_apis e google_apis_playstore', async t => {
  const root = await workspace(t);
  for (const folder of ['android-35/google_apis/arm64-v8a', 'android-36/google_apis_playstore/arm64-v8a', 'android-36/android-tv/arm64-v8a', 'android-34/google_apis/x86_64', 'android-33/google_apis/arm64-v8a']) await mkdir(path.join(root, 'system-images', folder), { recursive: true });
  for (const folder of ['android-35/google_apis/arm64-v8a', 'android-36/google_apis_playstore/arm64-v8a', 'android-36/android-tv/arm64-v8a', 'android-34/google_apis/x86_64']) await writeFile(path.join(root, 'system-images', folder, 'package.xml'), '<xml/>');
  assert.deepEqual((await installedSystemImages(root, 'arm64-v8a')).sort(), ['system-images;android-35;google_apis;arm64-v8a', 'system-images;android-36;google_apis_playstore;arm64-v8a']);
  assert.deepEqual(await installedSystemImages(path.join(root, 'nao-existe'), 'arm64-v8a'), []);
});

test('aparelho ligado: o lock do AVD com o pid de um emulador vivo vale, o de um pid reaproveitado não', async t => {
  const home = await workspace(t);
  await mkdir(path.join(home, 'mobile-runner-pixel_8-api35.avd'), { recursive: true });
  await writeFile(path.join(home, 'mobile-runner-pixel_8-api35.ini'), `path=${path.join(home, 'mobile-runner-pixel_8-api35.avd')}\n`);
  assert.equal(await avdRunning('mobile-runner-pixel_8-api35', { avdHome: home, isEmulator: async () => true }), false, 'sem lock não há emulador');
  await writeFile(path.join(home, 'mobile-runner-pixel_8-api35.avd/hardware-qemu.ini.lock'), '4242');
  assert.equal(await avdRunning('mobile-runner-pixel_8-api35', { avdHome: home, isEmulator: async pid => pid === 4242 }), true);
  assert.equal(await avdRunning('mobile-runner-pixel_8-api35', { avdHome: home, isEmulator: async () => false }), false);
  assert.equal(await avdRunning('mobile-runner-pixel_8-api35', { avdHome: home, platform: 'win32' }), true);
});

test('abrir o Simulador fora do Runner: open -a Simulator no aparelho que já está ligado, e só no Mac', { skip: process.platform !== 'darwin' && 'só no macOS' }, async () => {
  const calls = [];
  const udid = 'AAAAAAAA-0000-0000-0000-000000000001';
  await openSimulatorWindow(udid, { platform: 'darwin', exec: async (file, args) => { calls.push([path.basename(file), args]); return ''; } });
  assert.deepEqual(calls, [['open', ['-a', 'Simulator', '--args', '-CurrentDeviceUDID', udid]]]);
  await assert.rejects(openSimulatorWindow(udid, { platform: 'linux', exec: async () => '' }), { code: 'DEVICE_OPEN_UNSUPPORTED' });
  await assert.rejects(openSimulatorWindow('--evil', { platform: 'darwin', exec: async () => '' }), { code: 'DEVICE_ACTION_UNAVAILABLE' });
  await assert.rejects(openSimulatorWindow(udid, { platform: 'darwin', exec: async () => { throw new Error('falhou'); } }), { code: 'DEVICE_OPEN_FAILED' });
});

test('fechar o Simulador: o app sai, o aparelho fica ligado, e a configuração da pessoa volta ao que era', { skip: process.platform !== 'darwin' && 'só no macOS' }, async () => {
  const closeSimulatorWindow = (await import('../../../../../../src/contexts/devices/infrastructure/ios/simulator/window/simulator.mjs')).closeSimulatorWindow;
  for (const original of ['', '0']) {
    const calls = [];
    let running = true;
    const exec = async (file, args) => {
      const call = `${path.basename(file)} ${args.join(' ')}`;
      calls.push(call);
      if (call.startsWith('pgrep')) { if (running) return '1'; throw new Error('sem processo'); }
      if (call.startsWith('defaults read')) { if (original) return `${original}\n`; throw new Error('não existe'); }
      if (call.startsWith('osascript')) running = false;
      return '';
    };
    await closeSimulatorWindow({ platform: 'darwin', exec, pollMs: 1 });
    const writes = calls.filter(call => call.startsWith('defaults'));
    assert.equal(writes[1], 'defaults write com.apple.iphonesimulator DetachOnAppQuit -bool true');
    assert.equal(writes[2], original ? 'defaults write com.apple.iphonesimulator DetachOnAppQuit -bool false' : 'defaults delete com.apple.iphonesimulator DetachOnAppQuit');
    assert.ok(calls.findIndex(call => call.startsWith('osascript')) > calls.indexOf(writes[1]) && calls.findIndex(call => call.startsWith('osascript')) < calls.indexOf(writes[2]));
  }
  const calls = [];
  await closeSimulatorWindow({ platform: 'darwin', exec: async (file, args) => { calls.push(path.basename(file)); throw new Error('sem processo'); } });
  assert.deepEqual(calls, ['pgrep'], 'sem o Simulador aberto nada é tocado');
  await assert.rejects(closeSimulatorWindow({ platform: 'linux', exec: async () => '' }), { code: 'DEVICE_OPEN_UNSUPPORTED' });
  await assert.rejects(closeSimulatorWindow({ platform: 'darwin', waitMs: 5, pollMs: 1, exec: async file => (path.basename(file) === 'defaults' ? '' : '1') }), { code: 'DEVICE_CLOSE_FAILED' });
});

test('ligar o emulador de novo depois do X: sobe sem janela pelo nome do aparelho virtual, mesmo com o adb sem ver mais o emulador', async t => {
  const { restartEmulator } = await import('../../../../../../src/contexts/devices/infrastructure/inventory/virtual/device-power.mjs');
  const root = await workspace(t);
  const own = path.join(root, 'own'), avdHome = path.join(root, 'avd'), record = path.join(root, 'record'), launched = path.join(root, 'launched');
  const script = async (file, body) => { await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, `#!/bin/sh\n${body}\n`); await chmod(file, 0o755); };
  const sysdir = 'system-images/android-35/google_apis/arm64-v8a/';
  await mkdir(path.join(avdHome, 'mobile-runner-pixel_8-api35.avd'), { recursive: true });
  const abi = (await import('../../../../../../src/contexts/toolchain/infrastructure/android/android-sdk.mjs')).hostAvdArchitecture;
  await writeFile(path.join(avdHome, 'mobile-runner-pixel_8-api35.avd/config.ini'), `abi.type=${await abi() === 'arm64' ? 'arm64-v8a' : 'x86_64'}\nimage.sysdir.1=${sysdir}\n`);
  await mkdir(path.join(own, sysdir), { recursive: true });
  await script(path.join(own, 'platform-tools/adb'), `case "$*" in
  *"emu kill"*) echo "emu kill não deveria rodar" >> ${record}.err;;
  devices*) echo "List of devices attached"; if [ -f ${launched} ]; then printf 'emulator-5554\\tdevice\\n'; fi;;
  *sys.boot_completed*) echo 1;;
  *qemu.avd_name*) if [ -f ${launched} ]; then echo mobile-runner-pixel_8-api35; fi;;
  *dumpsys*connectivity*) echo 'NetworkAgentInfo{network{100}'; echo 'Capabilities: INTERNET&VALIDATED';;
esac
exit 0`);
  await script(path.join(own, 'emulator/emulator'), `case "$1" in
  -list-avds) echo mobile-runner-pixel_8-api35;;
  *) echo "$@" > ${record}; touch ${launched}; exec sleep 5;;
esac`);
  const saved = { ANDROID_HOME: process.env.ANDROID_HOME, ANDROID_AVD_HOME: process.env.ANDROID_AVD_HOME };
  process.env.ANDROID_HOME = own; process.env.ANDROID_AVD_HOME = avdHome;
  t.after(() => { for (const [key, value] of Object.entries(saved)) value === undefined ? delete process.env[key] : process.env[key] = value; });
  await assert.rejects(restartEmulator('emulator-5554', { window: false }), { code: 'DEVICE_UNREACHABLE' });
  const target = await restartEmulator('emulator-5554', { avd: 'avd:mobile-runner-pixel_8-api35', window: false, idleMs: 20000, pollMs: 20 });
  assert.equal(target.id, 'emulator-5554');
  assert.match((await readFile(record, 'utf8')).trim(), /^-avd mobile-runner-pixel_8-api35 .*-no-window/);
  assert.equal(await readFile(`${record}.err`, 'utf8').catch(() => ''), '', 'o emulador que já acabou não leva `emu kill`');
});

test('abrir o emulador com janela: lança sem -no-window depois de o antigo sair', async t => {
  const { reopenEmulatorWithWindow } = await import('../../../../../../src/contexts/devices/infrastructure/inventory/virtual/device-power.mjs');
  const root = await workspace(t);
  const own = path.join(root, 'own'), avdHome = path.join(root, 'avd'), record = path.join(root, 'record'), killed = path.join(root, 'killed'), launched = path.join(root, 'launched');
  const script = async (file, body) => { await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, `#!/bin/sh\n${body}\n`); await chmod(file, 0o755); };
  const sysdir = 'system-images/android-35/google_apis/arm64-v8a/';
  await mkdir(path.join(avdHome, 'mobile-runner-pixel_8-api35.avd'), { recursive: true });
  const abi = (await import('../../../../../../src/contexts/toolchain/infrastructure/android/android-sdk.mjs')).hostAvdArchitecture;
  await writeFile(path.join(avdHome, 'mobile-runner-pixel_8-api35.avd/config.ini'), `abi.type=${await abi() === 'arm64' ? 'arm64-v8a' : 'x86_64'}\nimage.sysdir.1=${sysdir}\n`);
  await mkdir(path.join(own, sysdir), { recursive: true });
  // O adb vê o emulador até receber o `emu kill`; depois só o que for lançado de novo aparece.
  await script(path.join(own, 'platform-tools/adb'), `case "$*" in
  *"emu kill"*) touch ${killed}; rm -f ${launched};;
  devices*) echo "List of devices attached"; if [ -f ${launched} ] || [ ! -f ${killed} ]; then printf 'emulator-5554\\tdevice\\n'; fi;;
  *sys.boot_completed*) echo 1;;
  *qemu.avd_name*) echo mobile-runner-pixel_8-api35;;
  *dumpsys*connectivity*) echo 'NetworkAgentInfo{network{100}'; echo 'Capabilities: INTERNET&VALIDATED';;
esac
exit 0`);
  await script(path.join(own, 'emulator/emulator'), `case "$1" in
  -list-avds) echo mobile-runner-pixel_8-api35;;
  *) echo "$@" > ${record}; touch ${launched}; exec sleep 5;;
esac`);
  const saved = { ANDROID_HOME: process.env.ANDROID_HOME, ANDROID_AVD_HOME: process.env.ANDROID_AVD_HOME };
  process.env.ANDROID_HOME = own; process.env.ANDROID_AVD_HOME = avdHome;
  t.after(() => { for (const [key, value] of Object.entries(saved)) value === undefined ? delete process.env[key] : process.env[key] = value; });
  const target = await reopenEmulatorWithWindow('emulator-5554', { idleMs: 20000, pollMs: 20 });
  assert.equal(target.id, 'emulator-5554');
  const argv = (await readFile(record, 'utf8')).trim();
  assert.match(argv, /^-avd mobile-runner-pixel_8-api35 /);
  assert.doesNotMatch(argv, /-no-window/);
  assert.match(argv, /-no-audio/);
  await assert.rejects(reopenEmulatorWithWindow('192.168.0.5:5555'), { code: 'DEVICE_ACTION_UNAVAILABLE' });
});

test('emulador com ou sem janela no Windows: o lock não nomeia o processo, a linha de comando vem pelo nome do aparelho virtual', async t => {
  const home = await workspace(t);
  await mkdir(path.join(home, 'mobile-runner-pixel_8-api35.avd'), { recursive: true });
  await writeFile(path.join(home, 'mobile-runner-pixel_8-api35.ini'), `path=${path.join(home, 'mobile-runner-pixel_8-api35.avd')}\n`);
  await writeFile(path.join(home, 'mobile-runner-pixel_8-api35.avd/hardware-qemu.ini.lock'), '');
  const ask = args => avdHeadless('mobile-runner-pixel_8-api35', { avdHome: home, platform: 'win32', readArgs: async (pid, name) => { assert.equal(name, 'mobile-runner-pixel_8-api35'); return args; } });
  assert.equal(await ask('qemu-system-x86_64.exe -avd mobile-runner-pixel_8-api35 -no-boot-anim'), false, 'com janela, sem o lock dizer o pid');
  assert.equal(await ask('qemu-system-x86_64.exe -avd mobile-runner-pixel_8-api35 -no-window'), true);
});

test('emulador com ou sem janela: o programa que segura o aparelho diz (headless e -no-window são sem janela; ilegível conta como sem janela)', async t => {
  const home = await workspace(t);
  await mkdir(path.join(home, 'mobile-runner-pixel_8-api35.avd'), { recursive: true });
  await writeFile(path.join(home, 'mobile-runner-pixel_8-api35.ini'), `path=${path.join(home, 'mobile-runner-pixel_8-api35.avd')}\n`);
  const lock = path.join(home, 'mobile-runner-pixel_8-api35.avd/hardware-qemu.ini.lock');
  const ask = args => avdHeadless('mobile-runner-pixel_8-api35', { avdHome: home, readArgs: async pid => { assert.equal(pid, 4242); return args; } });
  assert.equal(await ask('qemu'), true, 'sem lock não há o que ler');
  await writeFile(lock, '4242');
  assert.equal(await ask('/sdk/emulator/qemu/darwin-aarch64/qemu-system-aarch64-headless -avd mobile-runner-pixel_8-api35 -no-window'), true);
  assert.equal(await ask('qemu-system-aarch64 -avd mobile-runner-pixel_8-api35 -no-boot-anim -no-window'), true);
  assert.equal(await ask('/sdk/emulator/qemu/darwin-aarch64/qemu-system-aarch64 -avd mobile-runner-pixel_8-api35 -no-boot-anim -no-audio'), false);
  assert.equal(await avdHeadless('mobile-runner-pixel_8-api35', { avdHome: home, readArgs: async () => { throw new Error('ps falhou'); } }), true);
});

test('quando o Android instalou o app pela última vez: lê o lastUpdateTime do dumpsys, e sem a linha não há marca', () => {
  const dump = 'Packages:\n  Package [br.com.exemplo.app] (1f2e3d):\n    versionCode=12\n    firstInstallTime=2026-12-01 09:00:00\n    lastUpdateTime=2026-12-18 10:11:12\n    installerPackageName=null\n';
  assert.equal(updateStamp(dump), '2026-12-18 10:11:12');
  assert.equal(updateStamp(dump.replace('lastUpdateTime=2026-12-18 10:11:12', 'lastUpdateTime=2026-12-18 11:30:00')), '2026-12-18 11:30:00');
  assert.equal(updateStamp('Unable to find package: br.com.exemplo.app'), undefined);
});

test('janela do Simulador: só conta aberta com uma janela de verdade; o app rodando sem janela (botão vermelho) não é "fora", e fechar não usa Apple Events', { skip: process.platform !== 'darwin' && 'só no macOS' }, async () => {
  const ask = async (running, windows) => simulatorWindowOpen({ platform: 'darwin', exec: async file => {
    if (path.basename(file) === 'pgrep') { if (running) return '1'; throw new Error('sem processo'); }
    if (windows instanceof Error) throw windows;
    return `${windows}\n`;
  } });
  assert.equal(await ask(false, 0), false, 'app fechado');
  assert.equal(await ask(true, 0), false, 'app aberto sem nenhuma janela');
  assert.equal(await ask(true, 2), true);
  assert.equal(await ask(true, new Error('osascript falhou')), true, 'sem poder contar, vale o que o app aberto diz');
  assert.equal(await simulatorWindowOpen({ platform: 'linux', exec: async () => '1' }), false);
  const closeSimulatorWindow = (await import('../../../../../../src/contexts/devices/infrastructure/ios/simulator/window/simulator.mjs')).closeSimulatorWindow;
  const scripts = [];
  let running = true;
  await closeSimulatorWindow({ platform: 'darwin', pollMs: 1, exec: async (file, args) => {
    if (path.basename(file) === 'pgrep') { if (running) return '1'; throw new Error('sem processo'); }
    if (path.basename(file) === 'osascript') { scripts.push(args.join(' ')); running = false; }
    return '';
  } });
  assert.equal(scripts.length, 1);
  assert.match(scripts[0], /^-l JavaScript -e .*NSRunningApplication.*com\.apple\.iphonesimulator/);
  assert.doesNotMatch(scripts[0], /quit app|tell application|System Events/, 'nenhum Apple Event para outro app');
});
