import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import test from 'node:test';
import { promisify } from 'node:util';
import { acceptXcodeTerms } from '../../../../../../../src/contexts/toolchain/infrastructure/install/apple/xcode/accept-xcode-terms.mjs';
import { ACCEPT_TERMS_SCRIPT } from '../../../../../../../src/contexts/toolchain/infrastructure/install/apple/xcode/accept-xcode-terms.constants.mjs';

const pending = { ok: false, reason: 'LICENSE' }, ready = { ok: true, version: '27.3' };
const machine = (answers, fail) => {
  const calls = [], steps = [];
  return { calls, steps, options: { acceptLicenses: true, platform: 'darwin', env: { DEVELOPER_DIR: '/Applications/Xcode.app/Contents/Developer' }, probe: async () => answers.shift(),
    run: async (file, args) => { calls.push([file, ...args]); if (fail) throw fail; return { stdout: '' }; }, onProgress: ({ step }) => steps.push(step) } };
};

test('termos do Xcode: só com o aceite da pessoa, a senha fica com o macOS e só termina depois de conferir', async () => {
  const mac = machine([pending, ready]);
  assert.deepEqual(await acceptXcodeTerms(mac.options), { id: 'xcode-terms' });
  assert.deepEqual(mac.calls, [['/usr/bin/osascript', '-e', ACCEPT_TERMS_SCRIPT, '/Applications/Xcode.app/Contents/Developer']]);
  assert.deepEqual(mac.steps, ['password', 'done']);
  const refused = machine([]);
  await assert.rejects(acceptXcodeTerms({ ...refused.options, acceptLicenses: undefined }), { code: 'XCODE_TERMS_NOT_ACCEPTED' });
  assert.deepEqual(refused.calls, []);
  await assert.rejects(acceptXcodeTerms(machine([pending, pending]).options), { code: 'XCODE_LICENSE_REQUIRED' });
  await assert.rejects(acceptXcodeTerms(machine([{ ok: false, reason: 'MISSING' }]).options), { code: 'XCODE_REQUIRED' });
});

test('termos do Xcode: cancelar a senha é dito como é; outra falha não vira cancelamento', async () => {
  const failed = stderr => Object.assign(new Error('osascript'), { stderr });
  await assert.rejects(acceptXcodeTerms(machine([pending], failed('execution error: User canceled. (-128)')).options), { code: 'XCODE_TERMS_NOT_ACCEPTED' });
  await assert.rejects(acceptXcodeTerms(machine([pending], failed('xcodebuild: error (69)')).options), { code: 'TOOLCHAIN_INSTALL_FAILED' });
});

test('o comando do aceite trata a pasta do Xcode só como texto', { skip: process.platform !== 'darwin' && 'AppleScript só existe no macOS' }, async () => {
  const shown = ACCEPT_TERMS_SCRIPT.replace(/do shell script (.*) with prompt .* with administrator privileges/, 'return $1');
  const { stdout } = await promisify(execFile)('/usr/bin/osascript', ['-e', shown, "/Applications/X'; echo oi; '.app"]);
  const { stdout: read } = await promisify(execFile)('/bin/sh', ['-c', `printf '%s\\n' ${stdout.trim().replaceAll('&&', "'&&'")}`]);
  const folder = "/Applications/X'; echo oi; '.app", program = `${folder}/usr/bin/xcodebuild`;
  assert.deepEqual(read.trim().split('\n'), [`DEVELOPER_DIR=${folder}`, program, '-license', 'accept', '&&', `DEVELOPER_DIR=${folder}`, program, '-runFirstLaunch']);
});
