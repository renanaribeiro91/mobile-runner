import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pointAppAtDevServer } from '../../../../../src/contexts/source/infrastructure/live-sync/live-reload.mjs';

async function project(t, files) {
  const work = await mkdtemp(path.join(tmpdir(), 'mr-live-'));
  t.after(() => rm(work, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(work, name)), { recursive: true });
    await writeFile(path.join(work, name), text);
  }
  return work;
}

test('Android recebe o endereço e passa a permitir HTTP, sem repetir o atributo', async t => {
  const work = await project(t, { 'android/app/src/main/assets/capacitor.config.json': '{"appId":"a.b"}', 'android/app/src/main/AndroidManifest.xml': '<manifest><application android:label="x"/></manifest>' });
  const url = 'http://10.0.2.2:14200/__share/abc-1';
  await pointAppAtDevServer({ work, platform: 'android', url });
  await pointAppAtDevServer({ work, platform: 'android', url });
  assert.deepEqual(JSON.parse(await readFile(path.join(work, 'android/app/src/main/assets/capacitor.config.json'), 'utf8')).server, { url, cleartext: true, allowNavigation: ['10.0.2.2'] });
  assert.equal((await readFile(path.join(work, 'android/app/src/main/AndroidManifest.xml'), 'utf8')).match(/usesCleartextTraffic/g).length, 1);
});

test('Android com HTTP bloqueado no manifesto do app passa a permitir HTTP no Live Reload', async t => {
  const work = await project(t, { 'android/app/src/main/assets/capacitor.config.json': '{}', 'android/app/src/main/AndroidManifest.xml': '<manifest><application android:usesCleartextTraffic="false" android:label="x"/></manifest>' });
  await pointAppAtDevServer({ work, platform: 'android', url: 'http://10.0.2.2:14200/__share/abc-1' });
  assert.match(await readFile(path.join(work, 'android/app/src/main/AndroidManifest.xml'), 'utf8'), /android:usesCleartextTraffic="true"/);
});

test('iOS declara o uso da rede local', async t => {
  const work = await project(t, { 'ios/App/App/capacitor.config.json': '{}', 'ios/App/App/Info.plist': '<plist><dict><key>A</key><string>b</string></dict>\n</plist>\n' });
  await pointAppAtDevServer({ work, platform: 'ios', url: 'http://192.168.0.5:14200/__share/abc' });
  assert.match(await readFile(path.join(work, 'ios/App/App/Info.plist'), 'utf8'), /NSLocalNetworkUsageDescription.*<\/dict><\/plist>/s);
});

// The entry link redirects to `/`, which iOS Capacitor treats as external (Safari) unless the host is allowed.
test('iPhone por IPv6 navega do link de entrada para o app sem abrir o Safari', async t => {
  const work = await project(t, { 'ios/App/App/capacitor.config.json': '{"server":{"allowNavigation":["api.exemplo"]}}', 'ios/App/App/Info.plist': '<plist><dict></dict>\n</plist>\n' });
  await pointAppAtDevServer({ work, platform: 'ios', url: 'http://[2804:14d::a512]:14200/__share/abc' });
  const { server } = JSON.parse(await readFile(path.join(work, 'ios/App/App/capacitor.config.json'), 'utf8'));
  assert.deepEqual(server.allowNavigation, ['api.exemplo', '[2804:14d::a512]', '2804:14d::a512']);
});

test('build de Live Reload manda o console do app para o log nativo, lido sem o Inspetor Web', async t => {
  const work = await project(t, { 'ios/App/App/capacitor.config.json': '{"ios":{"loggingBehavior":"none","scheme":"App"}}', 'ios/App/App/Info.plist': '<plist><dict></dict>\n</plist>\n' });
  await pointAppAtDevServer({ work, platform: 'ios', url: 'http://192.168.0.5:14200/__share/abc' });
  assert.deepEqual(JSON.parse(await readFile(path.join(work, 'ios/App/App/capacitor.config.json'), 'utf8')).ios, { loggingBehavior: 'debug', scheme: 'App', webContentsDebuggingEnabled: true });
});

test('a tela do app aceita depuração na cópia da sessão mesmo que o projeto a desligue', async t => {
  for (const platform of ['android', 'ios']) {
    const file = platform === 'android' ? 'android/app/src/main/assets/capacitor.config.json' : 'ios/App/App/capacitor.config.json';
    const work = await project(t, { [file]: JSON.stringify({ [platform]: { webContentsDebuggingEnabled: false, scheme: 'App' } }), ...(platform === 'ios' ? { 'ios/App/App/Info.plist': '<plist><dict></dict>\n</plist>\n' } : { 'android/app/src/main/AndroidManifest.xml': '<manifest><application></application></manifest>' }) });
    await pointAppAtDevServer({ work, platform, url: 'http://192.168.0.5:14200/__share/abc' });
    assert.equal(JSON.parse(await readFile(path.join(work, file), 'utf8'))[platform].webContentsDebuggingEnabled, true, platform);
  }
});

test('endereço público nunca entra no app', async t => {
  const work = await project(t, { 'ios/App/App/capacitor.config.json': '{}' });
  await assert.rejects(pointAppAtDevServer({ work, platform: 'ios', url: 'http://8.8.8.8:80/' }), { code: 'NATIVE_SERVER_OVERRIDE_UNSAFE' });
});
