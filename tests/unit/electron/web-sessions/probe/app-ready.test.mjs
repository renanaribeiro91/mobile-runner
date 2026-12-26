import test from 'node:test';
import assert from 'node:assert/strict';
import { createAppReadyCheck } from '../../../../../electron/web-sessions/probe/app-ready.mjs';

test('a conferência de app pronto roda uma vez por sessão no ar, e outra vez depois que o núcleo reinicia', async () => {
  const answers = [];
  const check = createAppReadyCheck({ BrowserWindow: class { constructor() { throw new Error('sem janela'); } }, answer: (child, message) => answers.push([child, message.channel, message.payload.sessionId]) });
  const live = { id: 's1', state: 'RUNNING', readiness: 'HTTP_READY', serverUrl: 'http://localhost:4200' };
  check.note({ ...live, readiness: 'STARTING' }, 'core');
  check.note(live, 'core'); check.note(live, 'core');
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.deepEqual(answers, [['core', 'session.appReady', 's1']]);
  check.clear(); check.note(live, 'core');
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.equal(answers.length, 2);
});
