import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../../../shared/domain/errors/errors.mjs';
import { resolveBinary } from '../../../../../../shared/process/execution/binary/resolve-binary.mjs';
import { runIdle } from '../../../../../../shared/process/execution/idle/run-idle.mjs';
import { run } from '../../../connection/command/device-command.mjs';

// devicectl's only supported machine-readable output is a JSON file.
export async function devicectl(args, timeout = 30000, { idleMs, signal, onOutput, quiet = true } = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), 'mr-devicectl-'));
  try {
    const output = path.join(directory, 'result.json');
    const argv = ['devicectl', ...args, ...(quiet ? ['--quiet'] : []), '--json-output', output];
    await (idleMs ? runIdle(await xcrun(), argv, { idleMs, signal, onOutput }) : run(await xcrun(), argv, timeout)).catch(async error => {
      // CoreDevice writes the causal error to the JSON file too; classify from both.
      error.stdout = `${error.stdout ?? ''}${await readFile(output, 'utf8').catch(() => '')}`;
      throw error;
    });
    return JSON.parse(await readFile(output, 'utf8')).result;
  } finally { await rm(directory, { recursive: true, force: true }); }
}

export async function xcrun() {
  requireCondition(process.platform === 'darwin', 'TOOLCHAIN_MISSING');
  try { return await resolveBinary('xcrun'); } catch { throw new RunnerError('TOOLCHAIN_MISSING', { tool: 'xcrun' }); }
}
