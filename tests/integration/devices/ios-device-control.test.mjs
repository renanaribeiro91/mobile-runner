import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fixture } from '../../support/core/helpers.mjs';
import { createWdaManager } from '../../../src/contexts/devices/infrastructure/ios/agent/lifecycle/wda-manager.mjs';
import { createIosNative } from '../../../src/contexts/devices/infrastructure/ios/control/native/ios-native.mjs';
import { createDevicectlOps } from '../../../src/contexts/devices/infrastructure/ios/device/devicectl/ops-devicectl.mjs';
import { chooseTeam } from '../../../src/contexts/devices/infrastructure/ios/device/signing/signing-team.mjs';
import { signingTeams } from '../../../src/contexts/devices/infrastructure/ios/device/signing/team-certificates.mjs';
import { createPortForward } from '../../../src/contexts/devices/infrastructure/connection/command/port-forward.mjs';
import { openDevicePort } from '../../../src/contexts/devices/infrastructure/ios/device/socket/ios-device-socket.mjs';
import { createDeviceControl } from '../../../src/contexts/devices/application/session/control/device-control.mjs';
import { coreDeviceId, physicalHardware } from '../../../src/contexts/devices/infrastructure/ios/device/devicectl/physical-iphone.mjs';
import { devicectl } from '../../../src/contexts/devices/infrastructure/ios/device/devicectl/devicectl.mjs';
import { stillRunning } from '../../../src/contexts/devices/infrastructure/app/app-status.mjs';
import { terminateApp } from '../../../src/contexts/devices/infrastructure/app/app-launch.mjs';

const SAFARI = 'com.apple.mobilesafari';
const until = async (check, ms = 20000) => { const end = Date.now() + ms; for (;;) { const value = await check(); if (value) return value; if (Date.now() > end) return value; await new Promise(resolve => setTimeout(resolve, 500)); } };
const refOf = (text, pattern) => text.match(new RegExp(`\\[(e\\d+)\\] ${pattern}`))?.[1];

// Opt-in: a paired iPhone connected by cable, unlocked, with Developer Mode on (MR_E2E_IOS_DEVICE=iphone:<CoreDevice identifier>), Xcode, a development certificate of this Mac's
// keychain and network access to registry.npmjs.org and Apple's provisioning service. The first run builds and installs the agent on the phone (minutes);
// MR_E2E_WDA_ROOT (a folder inside MR_DATA_DIR) keeps that build between runs. The test types a few letters in Safari's address bar without sending them, clears them and goes home.
test('iPhone de verdade: o agente assinado com o time local abre pelo usbmux, a tela é lida, um toque e a digitação funcionam, e nada fica rodando depois', { timeout: 1800000 }, async t => {
  const device = process.env.MR_E2E_IOS_DEVICE;
  if (!device) { t.skip('MR_E2E_IOS_DEVICE não definido'); return; }
  const root = await fixture(t);
  const hardware = await physicalHardware(device);
  const team = chooseTeam(await signingTeams());
  const forwards = [];
  const wda = createWdaManager({ udid: device, root: process.env.MR_E2E_WDA_ROOT ?? path.join(root, 'wda'), waitMs: 600000, device: {
    hardwareUdid: hardware.udid, arch: hardware.arch, team, bundleId: `dev.mobilerunner.wda.${team.toLowerCase()}`,
    forward: async () => { const forward = await createPortForward({ open: () => openDevicePort({ udid: hardware.udid, port: 8100 }) }); forwards.push(forward); return forward; } } });
  let stopped = false;
  t.after(async () => { if (!stopped) await wda.stop(); });
  const native = createIosNative({ wda, physical: true, capture: async () => (await (await wda.ready()).screenshot()) });
  const operations = createDevicectlOps({ devicectl, deviceId: coreDeviceId(device), terminate: app => terminateApp('ios', device, app), running: app => stillRunning('ios', device, app) });
  const control = createDeviceControl({ native, operations, platform: 'ios' });

  await control.operate('app', 'launch', { params: { app: SAFARI } });
  const seen = await until(async () => { const view = await control.observe().catch(error => ({ text: '', error })); return view.text ? view : null; }, 900000);
  assert.ok(seen, 'o agente compilou, abriu no aparelho e leu a tela');
  assert.match(seen.text, /^obs \d+ · ios · \d+x\d+/);
  assert.equal(control.capabilities().state, 'ready');
  const shot = Buffer.from(await control.screenshot(), 'base64');
  assert.equal(shot.subarray(1, 4).toString(), 'PNG');

  const address = await until(async () => { const view = await control.observe(); return refOf(view.text, 'textbox "(?:Endereço|Address|Search|Pesquisar)[^"]*"') ?? refOf(view.text, 'button "(?:Endereço|Address)[^"]*"'); }, 15000);
  assert.ok(address, `a barra de endereço do Safari apareceu:\n${(await control.observe()).text.slice(0, 800)}`);
  const before = (await control.observe()).text;
  await control.send('tap', { ref: address });
  await control.send('type', { text: 'mr prova' });
  assert.ok(await until(async () => (await control.observe()).text.includes('mr prova'), 10000), 'o texto digitado apareceu no campo');
  await control.send('clear', { ref: refOf((await control.observe()).text, 'textbox "[^"]*" ') ?? address });
  await control.send('press', { key: 'home' });
  assert.notEqual((await control.observe()).text, before);

  await wda.stop(); stopped = true;
  assert.ok(await until(async () => { try { await fetch(`http://127.0.0.1:${forwards[0].port}/status`); return false; } catch { return true; } }, 10000), 'o encaminhamento fechou');
});
