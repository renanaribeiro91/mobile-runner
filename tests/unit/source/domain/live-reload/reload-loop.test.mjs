import test from 'node:test';
import assert from 'node:assert/strict';
import { createReloadWatch, reloadLoopCause } from '../../../../../src/contexts/source/domain/live-reload/reload-loop.mjs';

test('recarga em loop é avisada uma vez por crise; uso normal e cargas espaçadas não avisam', () => {
  const watch = createReloadWatch();
  assert.deepEqual([0, 1000, 2000, 3000, 4000].map(at => watch.load(at)), [null, null, null, null, null]);
  assert.equal(watch.load(5000), 6);
  assert.deepEqual([5500, 6000, 9000].map(at => watch.load(at)), [null, null, null]);
  assert.equal(watch.load(30000), null);
  assert.deepEqual([31000, 32000, 33000, 34000].map(at => watch.load(at)), [null, null, null, null]);
  assert.equal(watch.load(35000), 6);
  const calm = createReloadWatch();
  assert.deepEqual([0, 20000, 40000, 60000, 80000, 100000, 120000].map(at => calm.load(at)).filter(Boolean), []);
});

test('causa provável do loop sai do que o Runner viu: CSP, service worker, rede, mesmo endereço, vários endereços', () => {
  const same = ['http://h/login', 'http://h/login', 'http://h/login'];
  const cases = [
    [{ urls: same, lastError: "Refused to load the script because it violates the following Content Security Policy directive" }, 'CSP'],
    [{ urls: same, lastError: 'Service worker registration failed' }, 'SERVICE_WORKER'],
    [{ urls: same, lastError: 'TypeError: Failed to fetch' }, 'NETWORK'],
    [{ urls: same, lastError: '' }, 'SAME_ADDRESS'],
    [{ urls: ['http://h/a', 'http://h/b', 'http://h/a'], lastError: '' }, 'ADDRESSES'],
    [{ urls: [], lastError: '' }, 'UNKNOWN'],
  ];
  for (const [seen, cause] of cases) assert.equal(reloadLoopCause(seen).cause, cause);
  assert.match(reloadLoopCause({ urls: same }).text, /último endereço: http:\/\/h\/login/);
});

test('o aviso guarda os endereços da crise, do mais antigo ao mais novo', () => {
  const watch = createReloadWatch();
  for (const at of [0, 1, 2, 3, 4]) watch.load(at * 1000, `http://h/${at}`);
  assert.equal(watch.load(5000, 'http://h/5'), 6);
  assert.deepEqual(watch.recent().slice(-2), ['http://h/4', 'http://h/5']);
});
