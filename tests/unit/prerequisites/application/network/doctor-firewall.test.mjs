import test from 'node:test';
import assert from 'node:assert/strict';
import { firewallItem } from '../../../../../src/contexts/prerequisites/application/network/check-firewall.mjs';

const app = '/Applications/Mobile Runner.app/Contents/MacOS/Mobile Runner';
const listed = state => `Total number of apps = 2 \n1 : /Applications/Mobile Runner.app/Contents/Frameworks/Mobile Runner Helper.app \n             (${state} incoming connections)\n2 : /Applications/Outro.app \n             (Block incoming connections)\n`;

test('firewall só avisa quando bloqueia o Mobile Runner; o que o macOS ainda vai perguntar não é aviso', () => {
  assert.equal(firewallItem({ state: 'Firewall is disabled. (State = 0)', execPath: app }).status, 'ok');
  assert.equal(firewallItem({ state: 'Firewall is enabled. (State = 1)', apps: listed('Allow'), execPath: app }).status, 'ok');
  const blocked = firewallItem({ state: 'Firewall is enabled. (State = 1)', apps: listed('Block'), execPath: app });
  assert.equal(blocked.status, 'warn'); assert.match(blocked.message, /bloqueia/);
  const first = firewallItem({ state: 'Firewall is enabled. (State = 1)', apps: 'Total number of apps = 0 \n', execPath: app });
  assert.equal(first.status, 'ok'); assert.match(first.message, /Permitir/);
  assert.equal(firewallItem({ state: 'Firewall is enabled. (State = 1)', blockAll: 'Firewall has block all state set to enabled.', apps: listed('Allow'), execPath: app }).status, 'warn');
  assert.equal(firewallItem({ state: '', execPath: app }).status, 'warn');
});
