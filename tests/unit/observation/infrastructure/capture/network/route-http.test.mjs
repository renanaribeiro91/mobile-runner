import test from 'node:test';
import assert from 'node:assert/strict';
import { createRouteHttp } from '../../../../../../src/contexts/observation/infrastructure/capture/network/route-http.mjs';

const call = (url, extra = {}) => ({ kind: 'http', method: 'POST', url, status: 200, ...extra });

test('o que o inspetor já viu não é relatado de novo pela página; o que só a ponte nativa mandou é', async () => {
  let clock = 1000;
  const route = createRouteHttp({ now: () => clock, sleep: async ms => { clock += ms; } });
  route.inspector([call('https://api.test/web'), { kind: 'console', text: 'x' }]);
  const fresh = await route.unseen([call('https://api.test/web'), call('https://api.test/native'), { kind: 'console', text: 'ignorado' }]);
  assert.deepEqual(fresh.map(event => event.url), ['https://api.test/native']);
});

test('a mesma chamada de novo, muito depois, não é tomada por duplicata; o inspetor que chega depois do relato dentro da espera ainda a cobre', async () => {
  let clock = 0;
  const route = createRouteHttp({ now: () => clock, sleep: async ms => { clock += ms; route.inspector([call('https://api.test/late')]); } });
  assert.deepEqual(await route.unseen([call('https://api.test/late')]), [], 'o inspetor relatou durante a espera');
  clock += 60000;
  const quiet = createRouteHttp({ now: () => clock, sleep: async ms => { clock += ms; } });
  quiet.inspector([call('https://api.test/poll')]);
  clock += 60000;
  assert.equal((await quiet.unseen([call('https://api.test/poll')])).length, 1);
  assert.deepEqual(await quiet.unseen([]), []);
});
