import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reopenApp, startedByRunner } from '../../../../electron/app/reopen-app.mjs';

const execPath = '/Applications/Mobile Runner.app/Contents/MacOS/Mobile Runner';
const reopened = (isPackaged, here) => { const calls = []; reopenApp({ isPackaged, relaunch: options => calls.push(options) }, { execPath, env: {}, ...here }); return calls; };

test('no Mac quem reabre o Runner é o sistema, com a mesma pasta de dados; nos outros, ele mesmo', () => {
  assert.deepEqual(reopened(true, { platform: 'darwin' }), [{ execPath: '/usr/bin/open', args: ['-n', '/Applications/Mobile Runner.app', '--args', '--reopened-by-macos'] }]);
  assert.deepEqual(reopened(true, { platform: 'darwin', env: { MR_DATA_DIR: '/d' } })[0].args.slice(0, 3), ['-n', '--env', 'MR_DATA_DIR=/d']);
  assert.deepEqual([reopened(false, { platform: 'darwin' }), reopened(true, { platform: 'win32' }), reopened(true, { platform: 'linux' })], [[undefined], [undefined], [undefined]]);
});

test('reconhece o Runner que outro Runner abriu, e só ele, uma vez só', () => {
  const service = 'application.app.mobilerunner.12.34';
  const here = { platform: 'darwin', env: { XPC_SERVICE_NAME: service }, argv: [], pid: 7, uid: 501, print: name => name === `gui/501/${service}` ? '\tstate = running\n\tpid = 7\n' : '' };
  const started = (over, isPackaged = true) => startedByRunner({ isPackaged }, { ...here, ...over });
  assert.equal(started(), false, 'aberto pelo sistema');
  assert.equal(started({ print: () => '\tpid = 6\n' }), true, 'o serviço é do Runner que o abriu');
  assert.equal(started({ print: () => '' }), true, 'o Runner que o abriu já fechou');
  const deaf = { print: () => '' };
  assert.equal(started({ ...deaf, env: { XPC_SERVICE_NAME: `${service}.74D760E5-59A2-4AA6-BBB3-87968CDA40DC` } }), true, 'o nome que o sistema dá quando abre com opções');
  assert.equal(started({ ...deaf, env: { XPC_SERVICE_NAME: 'application.app.mobilerunner.helper.1.2' } }), false, 'outro programa do app');
  assert.equal(started({ ...deaf, argv: ['--reopened-by-macos'] }), false);
  assert.equal(started({ ...deaf, platform: 'linux' }), false);
  assert.equal(started({ ...deaf, env: { XPC_SERVICE_NAME: 'application.com.apple.Terminal.1.2' } }), false, 'aberto pelo terminal');
  assert.equal(started(deaf, false), false);
});
