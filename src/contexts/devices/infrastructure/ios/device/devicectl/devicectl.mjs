import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../../../shared/domain/errors/errors.mjs';
import { resolveBinary } from '../../../../../../shared/process/execution/binary/resolve-binary.mjs';
import { runIdle } from '../../../../../../shared/process/execution/idle/run-idle.mjs';
import { run } from '../../../connection/command/device-command.mjs';

/** What runs on each iPhone now, and the work that has one for itself. */
const running = new Map(), alone = new Map();

/** Runs `work` with nothing else of the Runner on the iPhone: what is asked meanwhile waits, and what is on the way ends first, or `work` is refused after `patienceMs`. */
export async function aloneOn(device, work, patienceMs = 10000) {
  while (alone.has(device)) await alone.get(device);
  const { promise, resolve } = Promise.withResolvers();
  alone.set(device, promise);
  let timer;
  try {
    const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new RunnerError('DEVICE_UNREACHABLE')), patienceMs); });
    await Promise.race([Promise.allSettled(running.get(device) ?? []), late]);
    return await work();
  } finally { clearTimeout(timer); alone.delete(device); resolve(); }
}

/** One command of devicectl. `inside`: it belongs to the work that has the iPhone for itself. */
export async function devicectl(args, timeout, { inside = false, ...options } = {}) {
  const at = args.indexOf('--device'), device = at < 0 ? undefined : args[at + 1];
  if (!device || inside) return command(args, timeout, options);
  while (alone.has(device)) await alone.get(device);
  const mine = command(args, timeout, options), all = running.get(device) ?? new Set();
  running.set(device, all.add(mine));
  try { return await mine; } finally { all.delete(mine); }
}

// devicectl's only supported machine-readable output is a JSON file.
async function command(args, timeout = 30000, { idleMs, signal, onOutput, quiet = true } = {}) {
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
