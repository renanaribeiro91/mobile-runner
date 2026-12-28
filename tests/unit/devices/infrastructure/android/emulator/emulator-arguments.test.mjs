import test from 'node:test';
import assert from 'node:assert/strict';
import { emulatorArguments } from '../../../../../../src/contexts/devices/infrastructure/android/emulator/emulator-arguments.mjs';

test('sem janela, no Mac o emulador desenha pela placa de vídeo; no Windows, no Linux e com janela a escolha é dele', () => {
  assert.deepEqual(emulatorArguments('pixel', { platform: 'darwin' }), ['-avd', 'pixel', '-no-boot-anim', '-no-window', '-gpu', 'host', '-no-audio']);
  for (const platform of ['win32', 'linux']) assert.deepEqual(emulatorArguments('pixel', { platform }), ['-avd', 'pixel', '-no-boot-anim', '-no-window', '-no-audio']);
  assert.deepEqual(emulatorArguments('pixel', { platform: 'darwin', window: true, dnsServers: ['10.0.0.1', '10.0.0.2'] }), ['-avd', 'pixel', '-no-boot-anim', '-no-audio', '-dns-server', '10.0.0.1,10.0.0.2']);
});
