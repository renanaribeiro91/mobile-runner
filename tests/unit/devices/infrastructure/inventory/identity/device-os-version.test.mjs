import test from 'node:test';
import assert from 'node:assert/strict';
import { androidVersionLabel, iosVersionLabel, simulatorVersionLabel } from '../../../../../../src/contexts/devices/infrastructure/inventory/identity/device-identity.mjs';

test('versão do Android vem do getprop; saída vazia ou estranha não vira rótulo', () => {
  assert.equal(androidVersionLabel('15\n'), 'Android 15');
  assert.equal(androidVersionLabel('8.1.0\r\n'), 'Android 8.1.0');
  assert.equal(androidVersionLabel(''), undefined);
  assert.equal(androidVersionLabel('error: device offline'), undefined);
});

test('versão do iPhone físico vem do devicectl; ausente não vira rótulo', () => {
  assert.equal(iosVersionLabel('26.5'), 'iOS 26.5');
  assert.equal(iosVersionLabel(undefined), undefined);
  assert.equal(iosVersionLabel('beta'), undefined);
});

test('versão do simulador vem do runtime em que o aparelho está listado', () => {
  const listing = { devices: {
    'com.apple.CoreSimulator.SimRuntime.iOS-18-6': [{ udid: 'AAAAAAAA-0000-0000-0000-000000000001' }],
    'com.apple.CoreSimulator.SimRuntime.iOS-26-5': [{ udid: 'AAAAAAAA-0000-0000-0000-000000000002' }],
    'com.apple.CoreSimulator.SimRuntime.watchOS-11-0': [{ udid: 'AAAAAAAA-0000-0000-0000-000000000003' }],
  } };
  assert.equal(simulatorVersionLabel(listing, 'AAAAAAAA-0000-0000-0000-000000000002'), 'iOS 26.5');
  assert.equal(simulatorVersionLabel(listing, 'AAAAAAAA-0000-0000-0000-000000000001'), 'iOS 18.6');
  assert.equal(simulatorVersionLabel(listing, 'AAAAAAAA-0000-0000-0000-000000000003'), undefined);
  assert.equal(simulatorVersionLabel(listing, 'missing'), undefined);
});
