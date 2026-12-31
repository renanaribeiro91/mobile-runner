import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from '../../../../../../support/core/helpers.mjs';
import { createSessionApp } from '../../../../../../../src/contexts/sessions/application/run/app/session/session-app.mjs';

const APP = 'br.com.exemplo.app', TARGET = { id: 'emulator-5554', name: 'Emulador' }, INTENT = { platform: 'android', stage: 'dsv' };

async function setup(t) {
  const told = [], asked = [];
  let stamp = 'T1', answer = false;
  const app = createSessionApp({ root: await fixture(t), sessions: new Map(), devices: { installStamp: async () => stamp },
    phase: async (_entry, code, message) => { told.push({ code, message }); }, confirmReplace: async request => { asked.push(request); return answer; } });
  const { confirm } = app.installOptions({}, TARGET, undefined, INTENT);
  return { told, asked, replace: () => confirm({ appId: APP, device: TARGET.id, source: 'release' }), noted: put => app.noteInstall({}, INTENT, TARGET, { appId: APP, sha256: 'a'.repeat(64) }, put), touch: value => { stamp = value; }, allow: () => { answer = true; } };
}

test('app que o próprio Runner instalou é trocado sem pergunta, mesmo quando o projeto compila sem a marca de desenvolvimento', async t => {
  const it = await setup(t);
  await it.noted({ reinstalled: true });
  assert.equal(await it.replace(), true);
  assert.deepEqual(it.asked, []);
  it.touch('T2');
  assert.equal(await it.replace(), false, 'outro app foi instalado por fora: volta a ser da pessoa');
  assert.equal(it.asked.length, 1);
});

test('app que a pessoa não deixou apagar continua dela: a próxima sessão pergunta de novo', async t => {
  const it = await setup(t);
  await it.noted({ kept: 'release' });
  assert.equal(await it.replace(), false);
  assert.equal(it.asked.length, 1);
});

test('a sessão diz que espera a resposta da pessoa, em vez de parecer parada na instalação', async t => {
  const it = await setup(t);
  it.allow();
  assert.equal(await it.replace(), true);
  assert.equal(it.told[0].code, 'APP_REPLACE_ASKED');
  assert.match(it.told[0].message, /Emulador não é uma versão de desenvolvimento\. Responda na janela do Runner/);
});
