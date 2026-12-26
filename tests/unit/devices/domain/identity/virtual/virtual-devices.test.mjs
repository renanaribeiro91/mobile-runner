import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { androidDeviceName, isCreatedAvd, parseAvdModels, parseSystemImages } from '../../../../../../src/contexts/devices/domain/identity/virtual/android-models.mjs';
import { isCreatedSimulator, parseSimulatorChoices, screenSize, simulatorDeviceName } from '../../../../../../src/contexts/devices/domain/identity/virtual/simulator-models.mjs';

const fixture = name => readFile(new URL(`../../../../../fixtures/virtual-devices/${name}`, import.meta.url), 'utf8');

test('modelos do Android: só celular, tablet e dobrável, por família e do mais novo ao mais antigo', async () => {
  const models = parseAvdModels(await fixture('avdmanager-list-device.txt'));
  const names = models.map(model => model.name);
  assert.equal(models.length, 70);
  assert.ok(!names.some(name => /Wear|Automotive|TV|Desktop|XR|Glasses/i.test(name)), 'relógio, carro, TV e óculos ficam de fora');
  assert.deepEqual([...new Set(models.map(model => model.family))], ['Pixel', 'Tablets', 'Dobráveis', 'Genéricos']);
  assert.deepEqual(names.slice(0, 7), ['Pixel 10', 'Pixel 10 Pro', 'Pixel 10 Pro XL', 'Pixel 9', 'Pixel 9 Pro', 'Pixel 9 Pro XL', 'Pixel 9a']);
  assert.equal(models.find(model => model.name === 'Pixel').id, 'pixel');
  assert.equal(models.find(model => model.name === 'Pixel Tablet').family, 'Tablets');
  assert.equal(models.find(model => model.name === 'Pixel Tablet').family, 'Tablets');
  assert.equal(models.find(model => model.name === 'Pixel 10 Pro Fold').family, 'Dobráveis');
  assert.equal(models.find(model => model.id === 'Classic 5X').family, 'Genéricos', 'o id com espaço segue inteiro');
  assert.equal(models.find(model => model.name === 'Medium Phone').family, 'Genéricos');
  assert.equal(parseAvdModels('').length, 0);
});

test('sistemas do Android: os pacotes instalados para o processador da máquina, do mais novo ao mais antigo', () => {
  const packages = ['system-images;android-34;google_apis;arm64-v8a', 'system-images;android-36;google_apis_playstore;arm64-v8a', 'system-images;android-35;google_apis;arm64-v8a',
    'system-images;android-35;google_apis;x86_64', 'system-images;android-35;android-tv;arm64-v8a', 'system-images;android-36.1;google_apis;arm64-v8a', 'platforms;android-35'];
  const systems = parseSystemImages(packages, 'arm64-v8a');
  assert.deepEqual(systems.map(system => system.id), ['system-images;android-36.1;google_apis;arm64-v8a', 'system-images;android-36;google_apis_playstore;arm64-v8a', 'system-images;android-35;google_apis;arm64-v8a', 'system-images;android-34;google_apis;arm64-v8a']);
  assert.equal(systems[1].name, 'Android 16 (API 36) · Google Play');
  assert.equal(systems[3].name, 'Android 14 (API 34) · Google APIs');
  assert.deepEqual(parseSystemImages(packages, 'x86_64').map(system => system.api), ['35']);
  assert.deepEqual(parseSystemImages([], 'arm64-v8a'), []);
});

test('nome do aparelho Android: único, do modelo e do sistema, e reconhecido como do Runner', () => {
  const choice = { model: 'pixel_8', api: '35', tag: 'google_apis' };
  assert.equal(androidDeviceName(choice, []), 'mobile-runner-pixel_8-api35');
  assert.equal(androidDeviceName(choice, ['mobile-runner-pixel_8-api35']), 'mobile-runner-pixel_8-api35-2');
  assert.equal(androidDeviceName(choice, new Set(['mobile-runner-pixel_8-api35', 'mobile-runner-pixel_8-api35-2'])), 'mobile-runner-pixel_8-api35-3');
  assert.equal(androidDeviceName({ model: 'Classic 5X', api: '36.1', tag: 'google_apis_playstore' }, []), 'mobile-runner-classic_5x-api36_1-play');
  assert.equal(androidDeviceName({ model: '2.7in QVGA', api: '34', tag: 'google_apis' }, []), 'mobile-runner-2_7in_qvga-api34');
  for (const name of ['mobile-runner-pixel_8-api35', 'mobile-runner-pixel_8-api35-2', 'mobile-runner-classic_5x-api36_1-play', 'mobile-runner-pixel_8-api35-play-3']) assert.equal(isCreatedAvd(name), true, name);
  for (const name of ['mobile-runner-36', 'Pixel_8_API_35', 'mobile-runner-pixel_8', 'mobile-runner-pixel 8-api35', '', undefined]) assert.equal(isCreatedAvd(name), false, String(name));
});

test('nome do Simulador: do modelo, com a marca do Runner, e número quando já existe', () => {
  assert.equal(simulatorDeviceName('iPhone 17 Pro', ['iPhone 17 Pro', 'Meu teste']), 'Mobile Runner - iPhone 17 Pro');
  assert.equal(simulatorDeviceName('iPhone 17 Pro', ['Mobile Runner - iPhone 17 Pro']), 'Mobile Runner - iPhone 17 Pro 2');
  assert.equal(simulatorDeviceName('iPhone 17 Pro', ['Mobile Runner - iPhone 17 Pro', 'Mobile Runner - iPhone 17 Pro 2']), 'Mobile Runner - iPhone 17 Pro 3');
  assert.equal(isCreatedSimulator('Mobile Runner - iPhone 17 Pro 2'), true);
  for (const name of ['iPhone 17 Pro', 'Runner-DSV-iOS-Validation', 'mobile runner - x', undefined]) assert.equal(isCreatedSimulator(name), false, String(name));
});

test('modelos e sistemas do iPhone: só o que algum iOS instalado aceita, com o tamanho de tela e iPhone antes de iPad', async () => {
  const types = JSON.parse(await fixture('simctl-devicetypes.json'));
  const runtimes = JSON.parse(await fixture('simctl-runtimes.json'));
  const sizes = { 'com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro': screenSize(JSON.parse(await fixture('simctl-profile-iphone-17-pro.json'))) };
  const { models, systems } = parseSimulatorChoices(types, runtimes, sizes);
  assert.deepEqual(systems, [{ id: 'com.apple.CoreSimulator.SimRuntime.iOS-26-5', name: 'iOS 26.5' }]);
  assert.equal(models.length, 65, 'relógio, TV e modelos que o iOS instalado não aceita ficam de fora');
  assert.deepEqual([...new Set(models.map(model => model.family))], ['iPhone', 'iPad']);
  const pro = models.find(model => model.name === 'iPhone 17 Pro');
  assert.deepEqual(pro, { id: 'com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro', name: 'iPhone 17 Pro', family: 'iPhone', size: '402 × 874', systems: ['com.apple.CoreSimulator.SimRuntime.iOS-26-5'] });
  assert.ok(models.findIndex(model => model.name === 'iPhone 17 Pro') < models.findIndex(model => model.name === 'iPhone 11'), 'o mais novo vem antes');
  assert.ok(!models.some(model => /Watch|Apple TV|Vision|iPod/.test(model.name)));
  assert.deepEqual(parseSimulatorChoices(types, { runtimes: [] }), { models: [], systems: [] }, 'sem iOS instalado não há o que criar');
  const unavailable = { runtimes: runtimes.runtimes.map(runtime => ({ ...runtime, isAvailable: false })) };
  assert.deepEqual(parseSimulatorChoices(types, unavailable).systems, []);
});

test('tamanho de tela: pixels divididos pela escala, e nada quando o perfil não informa', async () => {
  assert.equal(screenSize(JSON.parse(await fixture('simctl-profile-iphone-17-pro.json'))), '402 × 874');
  assert.equal(screenSize(JSON.parse(await fixture('simctl-profile-ipad-mini.json'))), '744 × 1133');
  assert.equal(screenSize({}), undefined);
  assert.equal(screenSize(null), undefined);
});
