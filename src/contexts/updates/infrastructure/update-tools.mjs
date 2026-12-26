// @ts-check
// The programs an update runs (git, npm, node), with the install's own environment and nothing secret in what they report.
import path from 'node:path';
import { exec } from '../../../shared/process/execution/child/child.mjs';
import { RunnerError } from '../../../shared/domain/errors/errors.mjs';
import { resolveBinary } from '../../../shared/process/execution/binary/resolve-binary.mjs';
import { runIdle } from '../../../shared/process/execution/idle/run-idle.mjs';
import { NETWORK, AUTH, MINUTE, UPDATE_SOURCE } from './updates.constants.mjs';

// Credentials never leave this module: user:password@ in URLs is masked before anything is written.
export const redact = text => String(text ?? '').replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^/@\s]+@/gi, '$1***@');
export const stripCredentials = url => { try { const parsed = new URL(url); parsed.username = ''; parsed.password = ''; return parsed.href; } catch { return url; } };

export async function tool(name, install) {
  try { return await resolveBinary(name, { extraDirs: install?.nodeBin ? [install.nodeBin] : [] }); }
  catch { throw new RunnerError('UPDATE_TOOLCHAIN_MISSING', { tool: name }); }
}
export const toolEnv = install => ({ ...process.env, GIT_TERMINAL_PROMPT: '0',
  PATH: [install?.nodeBin, process.env.PATH].filter(Boolean).join(path.delimiter) });

/**
 * Default Git runner: shell-less, never prompts (a missing credential fails instead of hanging).
 * @param {string[]} args
 * @param {{ install?: any, signal?: AbortSignal, timeout?: number, idleMs?: number }} [options]
 */
export async function defaultGit(args, { install, signal, timeout = MINUTE, idleMs } = {}) {
  try {
    // A download (`idleMs`) has no total limit while git reports progress; a quick question keeps its short one.
    if (idleMs) return (await runIdle(await tool('git', install), args, { signal, idleMs, env: toolEnv(install) })).stdout;
    const { stdout } = await exec(await tool('git', install), args, { encoding: 'utf8', shell: false, signal, timeout, maxBuffer: 16 * 1024 * 1024, env: toolEnv(install) });
    return stdout;
  } catch (error) {
    if (error instanceof RunnerError) throw error;
    const output = `${error.stderr ?? ''}\n${error.message ?? ''}`;
    throw new RunnerError(AUTH.test(output) ? 'UPDATE_GIT_AUTH_FAILED' : NETWORK.test(output) || error.killed ? 'UPDATE_NETWORK_UNREACHABLE' : 'UPDATE_GIT_FAILED',
      { cause: 'git', message: redact(output).trim().split('\n').slice(-3).join('\n') });
  }
}

/** A test or a private mirror names another source in the install record; everyone else follows the product's repository. @param {any} install */
export const sourceOf = install => (typeof install?.updateSource === 'string' && install.updateSource) || UPDATE_SOURCE;
