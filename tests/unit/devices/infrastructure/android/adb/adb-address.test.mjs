import assert from 'node:assert/strict';
import test from 'node:test';
import { adbPhones, onDevice, reconnectWireless } from '../../../../../../src/contexts/devices/infrastructure/android/adb/adb-address.mjs';
import { androidAdbTargets } from '../../../../../../src/contexts/devices/infrastructure/android/adb/adb-devices.mjs';

/** adb with these devices listed; `owners` says which phone answers at each address. */
function adb(lines, owners) {
  const calls = [];
  const exec = async (_adb, args) => {
    calls.push(args.join(' '));
    if (args[0] === 'devices') return `List of devices attached\n${lines.join('\n')}\n`;
    if (args[0] === 'connect') return `connected to ${args[1]}`;
    return `${owners[args[1]] ?? ''}\n`;
  };
  return { exec, calls };
}

test('o mesmo Android no cabo e no Wi-Fi é um só; tirar o cabo muda o caminho, nunca o celular', async () => {
  const cable = 'R58A device usb:1-1 model:Pixel_7', wifi = '192.168.0.5:5555 device model:Pixel_7', owners = { '192.168.0.5:5555': 'R58A' };
  const both = adb([wifi, cable], owners);
  assert.deepEqual(androidAdbTargets(await adbPhones('adb', both.exec)).map(phone => [phone.id, phone.connection]), [['R58A', 'usb']]);
  assert.deepEqual(onDevice('R58A'), ['-s', 'R58A']);
  const pulled = adb([wifi], owners);
  assert.deepEqual(androidAdbTargets(await adbPhones('adb', pulled.exec)).map(phone => [phone.id, phone.connection]), [['R58A', 'wifi']]);
  assert.deepEqual(onDevice('R58A'), ['-s', '192.168.0.5:5555']);
  assert.ok(!pulled.calls.some(call => call.includes('getprop')), 'quem é o celular se pergunta uma vez');
  await adbPhones('adb', both.exec);
  assert.deepEqual(onDevice('R58A'), ['-s', 'R58A'], 'o cabo volta a ser o caminho');
});

test('o cabo ainda sem permissão não esconde o celular que responde no Wi-Fi', async () => {
  const { exec } = adb(['R58B unauthorized usb:1-1', 'adb-R58B-x1._adb-tls-connect._tcp device model:Pixel_8'], { 'adb-R58B-x1._adb-tls-connect._tcp': 'R58B' });
  assert.deepEqual(androidAdbTargets(await adbPhones('adb', exec)), [{ id: 'R58B', name: 'Pixel 8', state: 'ATTACHED', physical: true, connection: 'wifi' }]);
});

test('aparelhos que respondem um número que não é só deles seguem separados', async () => {
  const { exec } = adb(['10.0.0.1:5555 device model:A', '10.0.0.2:5555 device model:B'], { '10.0.0.1:5555': 'EMULATOR36X1X11X0', '10.0.0.2:5555': 'EMULATOR36X1X11X0' });
  assert.deepEqual((await adbPhones('adb', exec)).map(phone => phone.id), ['10.0.0.1:5555', '10.0.0.2:5555']);
});

test('o celular do Wi-Fi que o adb largou é chamado pelo último endereço, e só vale se for ele', async () => {
  await adbPhones('adb', adb(['192.168.0.9:5555 device'], { '192.168.0.9:5555': 'R58C' }).exec);
  assert.equal(await reconnectWireless('adb', 'R58C', adb([], { '192.168.0.9:5555': 'OUTRO' }).exec), false);
  assert.equal(await reconnectWireless('adb', 'R58C', adb([], { '192.168.0.9:5555': 'R58C' }).exec), true);
  assert.equal(await reconnectWireless('adb', 'R58D', adb([], {}).exec), false, 'um celular só de cabo não tem endereço');
});

test('a ponte que um Runner fechado deixou no adb não aparece como celular; um celular sem resposta aparece', async () => {
  const { exec } = adb(['127.0.0.1:65466 offline', 'R58E offline usb:1-1 model:Pixel_9'], {});
  assert.deepEqual(androidAdbTargets(await adbPhones('adb', exec)).map(phone => [phone.id, phone.state]), [['R58E', 'OFFLINE']]);
});
