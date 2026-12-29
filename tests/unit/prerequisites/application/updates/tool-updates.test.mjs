import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { androidSdkUpdates, createToolUpdates, studioUpdate, xcodeUpdate } from '../../../../../src/contexts/prerequisites/application/updates/tool-updates.mjs';
import { updateSdkPackage } from '../../../../../src/contexts/toolchain/infrastructure/install/android/install-android-sdk.mjs';
import { installAndroidStudio } from '../../../../../src/contexts/toolchain/infrastructure/install/android/install-android-studio.mjs';
import { createToolInstalls } from '../../../../../src/entrypoints/core/machine/tool-installs.mjs';

const folderFor = async t => { const folder = await mkdtemp(path.join(os.tmpdir(), 'versoes-')); t.after(() => rm(folder, { recursive: true, force: true })); return folder; };
const feed = `<products><channel id="AI-1-beta" status="beta"><build number="AI-271.1.1.2711.9" version="Beta | 2027.1.1"/></channel>
<channel id="AI-1-release" status="release" url="x"><build apiVersion="AI-262.10968.63" number="AI-262.10968.63.2623.17261753" version="Rabbit 3 | 2026.2.3 Patch 1"/></channel></products>`;
const xcode = JSON.stringify({ results: [{ version: '27.3', minimumOsVersion: '26.6' }] });
const pack = (name, [major, minor, micro], channel) => `<remotePackage path="${name}"><revision><major>${major}</major><minor>${minor}</minor><micro>${micro}</micro></revision><channelRef ref="channel-${channel}"/></remotePackage>`;
const manifest = [pack('platform-tools', [38, 0, 0], 2), pack('platform-tools', [37, 0, 3], 0), pack('emulator', [37, 3, 10], 0)].join('');

test('Android Studio: compara com o canal estável e nunca oferece uma beta; quem já está na última não vê nada', async t => {
  const place = await folderFor(t), info = build => writeFile(path.join(place, 'product-info.json'), JSON.stringify({ buildNumber: build }));
  const look = () => studioUpdate({ fetch: async () => feed, find: async () => place, platform: 'win32' });
  await info('251.10.10.2512.1');
  assert.deepEqual(await look(), [{ id: 'android-studio', current: '2025.1.2', latest: '2026.2.3 Patch 1', installId: 'android-studio-update' }]);
  await info('262.10968.63.2623.17261753');
  assert.deepEqual(await look(), []);
  assert.deepEqual(await studioUpdate({ fetch: async () => { throw new Error('sem Android Studio não há o que perguntar'); }, find: async () => null }), []);
});

test('Android Studio posto por outro instalador no Linux mostra a versão nova sem botão, e o Runner não cria uma segunda cópia', async t => {
  const place = await folderFor(t);
  await writeFile(path.join(place, 'product-info.json'), JSON.stringify({ buildNumber: '251.10.10.2512.1' }));
  const [update] = await studioUpdate({ fetch: async () => feed, find: async () => place, platform: 'linux' });
  assert.equal(update.installId, undefined);
  assert.match(update.note, /programa que o instalou/);
  await assert.rejects(installAndroidStudio({ platform: 'linux', update: true, places: [path.join(place, 'runner'), place], run: async () => { throw new Error('não deveria chegar aqui'); } }), { code: 'TOOLCHAIN_UNSUPPORTED' });
});

test('Android Studio aberto não é trocado: a pessoa fica sabendo antes de qualquer download', async t => {
  const place = path.join(await folderFor(t), 'Android Studio.app');
  await mkdir(path.join(place, 'Contents'), { recursive: true }); await writeFile(path.join(place, 'Contents', 'Info.plist'), '');
  const run = async file => { assert.equal(file, '/bin/ps'); return { stdout: `/sbin/launchd\n${place}/Contents/MacOS/studio\n` }; };
  await assert.rejects(installAndroidStudio({ platform: 'darwin', update: true, places: [place], run, pageUrl: 'http://127.0.0.1:1/' }), { code: 'TOOL_IS_OPEN' });
});

test('Xcode: oferece a versão nova só quando este macOS a aceita; senão diz qual macOS ela pede', async () => {
  const look = (version, macos) => xcodeUpdate({ fetch: async () => xcode, probe: async () => ({ ok: true, version }), macos: async () => macos, platform: 'darwin' });
  assert.deepEqual(await look('26.5', '26.7.5'), [{ id: 'xcode', current: '26.5', latest: '27.3', installId: 'xcode-update' }]);
  assert.deepEqual(await look('26.5', '26.2'), [{ id: 'xcode', current: '26.5', latest: '27.3', note: 'Precisa do macOS 26.6 ou mais novo.' }]);
  assert.deepEqual(await look('27.3', '26.7.5'), []);
  assert.deepEqual(await xcodeUpdate({ fetch: async () => { throw new Error('o Xcode é só do Mac'); }, platform: 'linux' }), []);
});

test('Android SDK: só o que está instalado é comparado, e com o canal estável', async t => {
  const sdk = await folderFor(t);
  assert.deepEqual(await androidSdkUpdates({ sdk, fetch: async () => { throw new Error('sem SDK não há o que perguntar'); } }), []);
  await mkdir(path.join(sdk, 'platform-tools'));
  await writeFile(path.join(sdk, 'platform-tools', 'source.properties'), 'Pkg.UserSrc=false\nPkg.Revision=37.0.1\n');
  assert.deepEqual(await androidSdkUpdates({ sdk, fetch: async () => manifest }), [{ id: 'adb', current: '37.0.1', latest: '37.0.3', installId: 'android-sdk-update' }]);
  await writeFile(path.join(sdk, 'platform-tools', 'source.properties'), 'Pkg.Revision=37.0.3\n');
  assert.deepEqual(await androidSdkUpdates({ sdk, fetch: async () => manifest }), []);
  await assert.rejects(updateSdkPackage('platform-tools', { sdk, javaHome: '/java' }), { code: 'ANDROID_LICENSE_NOT_ACCEPTED' });
});

test('o que está instalado é lido a cada vez e só a resposta das fontes é guardada; fonte fora do ar não faz a novidade sumir', async () => {
  let asked = 0, down = false, clock = 0, current = '1';
  const fetch = async () => { asked++; if (down) throw new Error('sem rede'); return '2'; };
  const tool = async ({ fetch: read }) => { const latest = await read('https://exemplo.com/versao'); return latest === current ? [] : [{ id: 'xcode', current, latest }]; };
  const broken = async () => { throw new Error('sem resposta'); };
  const updates = createToolUpdates({ fetch, sources: [tool, broken], now: () => clock });
  const ids = async options => (await updates.list(options)).map(item => item.id);
  down = true;
  assert.deepEqual(await ids(), []);
  down = false;
  assert.deepEqual(await ids(), ['xcode']);
  assert.deepEqual(await ids(), ['xcode']);
  assert.equal(asked, 2);
  down = true;
  assert.deepEqual(await ids({ fresh: true }), ['xcode']);
  clock += 7 * 60 * 60 * 1000;
  assert.deepEqual(await ids(), ['xcode']);
  assert.equal(asked, 4);
  current = '2';
  assert.deepEqual(await ids(), []);
});

test('a conexão Android e o emulador não são trocados debaixo de uma sessão Android em andamento', async () => {
  let sessions = [{ platform: 'android', state: 'APP_READY' }];
  const { install, installers } = createToolInstalls({ window: { emit() {} }, sessions: { coordinator: { states: () => sessions } } });
  for (const id of ['android-sdk-update', 'android-emulator-update']) {
    installers[id] = async () => ({ id });
    await assert.rejects(install({ id, acceptLicenses: true }), { code: 'ANDROID_SESSION_RUNNING' });
  }
  sessions = [{ platform: 'ios', state: 'APP_READY' }, { platform: 'android', state: 'STOPPED' }];
  assert.equal((await install({ id: 'android-sdk-update', acceptLicenses: true, wait: true })).status, 'installed');
});

test('Xcode pela App Store: o andamento aparece nas linhas dele, comece quem começar, e o fim manda conferir de novo', async () => {
  const events = [];
  let say;
  const { installers, install, updates } = createToolInstalls({ window: { emit: (_channel, event) => events.push(event) } },
    { storeWatch: ({ tell }) => { say = tell; return { follow() {} }; }, toolUpdates: { list: async () => [] } });
  installers['xcode-update'] = async () => ({ pending: true });
  assert.equal((await install({ id: 'xcode-update', wait: true })).status, 'waiting');
  await updates();
  say(17); say(null);
  assert.deepEqual(events.filter(event => event.id === 'xcode-update'), [{ id: 'xcode-update', status: 'waiting' },
    { id: 'xcode-update', status: 'started', step: 'store', percent: 17 }, { id: 'xcode-update', status: 'installed' }]);
  assert.equal(events.filter(event => event.id === 'xcode').length, 2);
});

test('Atualizar o emulador troca o que está em uso, mesmo quando o sdkmanager instala em outra pasta', { skip: process.platform === 'win32' }, async t => {
  const sdk = await folderFor(t), record = version => `<localPackage path="emulator" obsolete="false"><revision>${version.split('.').map((part, index) => `<${['major', 'minor', 'micro'][index]}>${part}</${['major', 'minor', 'micro'][index]}>`).join('')}</revision></localPackage>`;
  const put = async (folder, version, recorded = true) => {
    await mkdir(path.join(sdk, folder), { recursive: true });
    await writeFile(path.join(sdk, folder, 'source.properties'), `Pkg.Revision=${version}\n`);
    if (recorded) await writeFile(path.join(sdk, folder, 'package.xml'), record(version));
  };
  const update = async script => {
    await mkdir(path.join(sdk, 'cmdline-tools/latest/bin'), { recursive: true });
    await writeFile(path.join(sdk, 'cmdline-tools/latest/bin/sdkmanager'), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
    return updateSdkPackage('emulator', { sdk, javaHome: sdk, acceptLicenses: true });
  };
  const offered = () => androidSdkUpdates({ sdk, fetch: async () => manifest });
  await put('emulator', '37.1.8', false);
  assert.equal((await offered())[0].current, '37.1.8');
  await assert.rejects(update('exit 0'), { code: 'TOOLCHAIN_INSTALL_FAILED' }, 'nada foi instalado: não pode dizer que foi');
  assert.equal((await offered())[0].current, '37.1.8', 'a falha não tira o que a pessoa tinha');
  await put('emulator-antigo', '36.9.10');
  await put('emulator-copia', '37.3.10');
  await update('exit 0');
  assert.deepEqual(await offered(), [], 'a linha deixa de oferecer a versão que acabou de entrar');
  assert.deepEqual((await readdir(sdk)).sort(), ['cmdline-tools', 'emulator', 'emulator-antigo']);
});
