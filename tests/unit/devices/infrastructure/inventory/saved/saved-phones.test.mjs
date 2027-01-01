import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { createSavedPhones } from '../../../../../../src/contexts/devices/infrastructure/inventory/saved/saved-phones.mjs';
import { fixture } from '../../../../../support/core/helpers.mjs';

test('o celular usado fica salvo depois de fechar o Runner, sai quando a pessoa esquece, e um arquivo estragado não impede nada', async t => {
  const root = await fixture(t);
  assert.deepEqual(await createSavedPhones(root).list(), []);
  await createSavedPhones(root).add({ id: 'a', platform: 'android', name: 'Galaxy', connection: 'usb', ready: true });
  await createSavedPhones(root).add({ id: 'b', platform: 'ios', name: 'iPhone', ready: true });
  assert.deepEqual((await createSavedPhones(root).list()).toSorted((x, y) => x.id < y.id ? -1 : 1), [{ id: 'a', platform: 'android', name: 'Galaxy' }, { id: 'b', platform: 'ios', name: 'iPhone' }]);
  await createSavedPhones(root).forget('a');
  assert.deepEqual((await createSavedPhones(root).list()).map(phone => phone.id), ['b']);
  await writeFile(path.join(root, 'saved-phones.json'), '{estragado');
  assert.deepEqual(await createSavedPhones(root).list(), []);
});
