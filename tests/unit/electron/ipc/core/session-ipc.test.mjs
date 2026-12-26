import test from 'node:test';
import assert from 'node:assert/strict';
import { validators } from '../../../../../electron/ipc/validation/ipc-schemas.mjs';

test('session.start exige seleção válida e digest, sem campos extras', () => {
  const intent = { repositoryId: 'example.app', stage: 'prod', platform: 'web', variant: '', sourceMode: 'local' };
  const payload = { intent, planDigest: 'a'.repeat(64) };
  assert.equal(validators['session.start'](payload), true);
  assert.equal(validators['session.start']({ ...payload, planDigest: 'fake' }), false);
  assert.equal(validators['session.start']({ ...payload, intent: { ...intent, ref: 'main' } }), false);
  assert.equal(validators['session.start']({ ...payload, prodConfirmed: true }), false);
  assert.equal(validators['session.start']({ ...payload, extra: true }), false);
});

test('links é uma lista de 1 a 16 projetos únicos com a versão (pasta ou ref); endereços, ref na pasta e valor único são recusados', () => {
  const intent = { repositoryId: 'example.app', stage: 'qa', platform: 'web', variant: '' };
  const id = index => ({ repositoryId: `projeto-${index}`, sourceMode: 'local' });
  assert.equal(validators['session.plan']({ ...intent, links: [id(0), id(1)] }), true);
  assert.equal(validators['session.start']({ intent: { ...intent, links: [id(0)] }, planDigest: 'a'.repeat(64) }), true);
  assert.equal(validators['session.plan']({ ...intent, links: Array.from({ length: 16 }, (_, index) => id(index)) }), true);
  for (const links of [[], [id(0), id(0)], Array.from({ length: 17 }, (_, index) => id(index)), id(0), [{ repositoryId: 'http://localhost:4200/x', sourceMode: 'local' }], [{ repositoryId: '../x', sourceMode: 'local' }], ['projeto-0'], [{ repositoryId: 'a', sourceMode: 'local', ref: 'main' }], [{ repositoryId: 'a', sourceMode: 'ref' }]]) {
    assert.equal(validators['session.plan']({ ...intent, links }), false, JSON.stringify(links).slice(0, 80));
  }
  assert.equal(validators['session.plan']({ ...intent, links: [{ repositoryId: 'a', sourceMode: 'ref', ref: 'develop' }] }), true);
  assert.equal(validators['session.plan']({ ...intent, remoteUrls: ['http://localhost:4200/x'] }), false);
});

test('session.stop aceita alsoStop só com ids de sessão e session.relink exige sessão e projeto', () => {
  const sessionId = '11111111-1111-4111-8111-111111111111';
  assert.equal(validators['session.stop']({ sessionId, alsoStop: [sessionId] }), true);
  assert.equal(validators['session.stop']({ sessionId, alsoStop: ['x'] }), false);
  assert.equal(validators['session.relink']({ sessionId, repositoryId: 'carrinho' }), true);
  assert.equal(validators['session.relink']({ sessionId }), false);
  for (const source of ['local', 'published']) assert.equal(validators['session.relink']({ sessionId, repositoryId: 'carrinho', source }), true, source);
  for (const source of ['remote', '', 1]) assert.equal(validators['session.relink']({ sessionId, repositoryId: 'carrinho', source }), false, String(source));
});
