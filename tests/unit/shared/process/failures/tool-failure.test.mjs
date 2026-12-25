import test from 'node:test';
import assert from 'node:assert/strict';
import { toolFailure } from '../../../../../src/shared/process/failures/tool-failure.mjs';
import { RunnerError } from '../../../../../src/shared/domain/errors/errors.mjs';

test('falha de ferramenta guarda as linhas dela e a última que nomeia o problema como causa', () => {
  const error = Object.assign(new Error('exit 1'), { stderr: 'Preparing\nAn error was encountered processing the command (domain=NSPOSIXErrorDomain, code=2):\nUnable to boot device in current state: Creating\n', stdout: '' });
  const failure = toolFailure('DEVICE_BOOT_FAILED', error, 'Simulador');
  assert.equal(failure.code, 'DEVICE_BOOT_FAILED');
  assert.equal(failure.details.source, 'Simulador');
  assert.equal(failure.details.cause, 'Unable to boot device in current state: Creating');
  assert.deepEqual(failure.details.output.at(0), 'Preparing');
});

test('sem saída da ferramenta, a causa é a mensagem do erro; erro do Runner passa como está; token não aparece', () => {
  assert.equal(toolFailure('APP_LAUNCH_FAILED', new Error('spawn adb ENOENT')).details.cause, 'spawn adb ENOENT');
  const own = new RunnerError('RUNNER_BUSY');
  assert.equal(toolFailure('APP_LAUNCH_FAILED', own), own);
  const leaked = toolFailure('TOOLCHAIN_INSTALL_FAILED', { stderr: 'error: _authToken=SENTINEL-1234567890 rejected' });
  assert.doesNotMatch(JSON.stringify(leaked.details), /SENTINEL-1234567890/);
});
