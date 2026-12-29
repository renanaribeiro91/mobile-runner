import assert from 'node:assert/strict';
import test from 'node:test';
import { simulatorsUnread } from '../../../../../../src/contexts/devices/infrastructure/inventory/list/device-targets.mjs';

test('Simuladores que a Apple não lista: a causa é a do Xcode; com ele pronto, a da ferramenta', async () => {
  const why = async probe => (await simulatorsUnread(new Error('exit 69'), async () => probe)).code;
  assert.equal(await why({ ok: false, reason: 'LICENSE' }), 'XCODE_LICENSE_REQUIRED');
  assert.equal(await why({ ok: false, reason: 'MISSING' }), 'XCODE_REQUIRED');
  assert.equal(await why({ ok: true, version: '27.3' }), 'IOS_DEVICES_UNREADABLE');
});
