import assert from 'node:assert/strict';
import test from 'node:test';
import { findTarget } from '../../../../../../src/contexts/devices/infrastructure/inventory/list/device-targets.mjs';

const targets = [
  { id: 'emulator-5554', name: 'emulator-5554', state: 'ATTACHED' },
  { id: 'avd:mobile-runner-36', name: 'mobile-runner-36', state: 'BOOTABLE' },
  { id: 'AAAAAAAA-0000-0000-0000-000000000001', name: 'iPhone 16 (iOS 18.2)', state: 'BOOTABLE' },
];

test('o aparelho é achado pelo id, pelo nome e sem diferenciar maiúsculas', () => {
  assert.equal(findTarget(targets, 'avd:mobile-runner-36').id, 'avd:mobile-runner-36');
  assert.equal(findTarget(targets, 'mobile-runner-36').id, 'avd:mobile-runner-36');
  assert.equal(findTarget(targets, 'Mobile-Runner-36').id, 'avd:mobile-runner-36');
  assert.equal(findTarget(targets, 'iPhone 16').id, 'AAAAAAAA-0000-0000-0000-000000000001');
  assert.equal(findTarget(targets, 'emulator-5554').state, 'ATTACHED');
});

test('nome desconhecido ou vazio não escolhe nada', () => {
  assert.equal(findTarget(targets, 'pixel-9'), undefined);
  assert.equal(findTarget(targets, ''), undefined);
});

test('um nome que vários aparelhos têm escolhe o que está ligado e, se isso não decidir, não escolhe nenhum', () => {
  const models = [
    { id: 'A', name: 'iPhone 16 (iOS 17.5)', state: 'BOOTABLE' },
    { id: 'B', name: 'iPhone 16 (iOS 18.2)', state: 'ATTACHED' },
  ];
  assert.equal(findTarget(models, 'iPhone 16').id, 'B');
  assert.equal(findTarget(models.map(item => ({ ...item, state: 'BOOTABLE' })), 'iPhone 16'), undefined);
  assert.equal(findTarget([...models, { id: 'C', name: 'iPhone 16 (iOS 18.4)', state: 'ATTACHED' }], 'iPhone 16'), undefined);
  assert.equal(findTarget(models, 'iPhone 16 (iOS 17.5)').id, 'A');
});
