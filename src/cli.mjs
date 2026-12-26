#!/usr/bin/env node
import { once } from 'node:events';
import { realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { migrateDataDir } from './contexts/housekeeping/infrastructure/data-migrations.mjs';
import { parseArguments } from './entrypoints/cli/arguments/arguments.mjs';
import { CLI_HELP } from './entrypoints/cli/arguments/help.constants.mjs';
import { failureReport, humanReport } from './entrypoints/cli/execution/report.mjs';
import { dataDir } from './shared/files/paths/paths.mjs';
import { acquireRunnerLock } from './shared/files/locks/runner-lock.mjs';

const WRITES = ['cache.prune', 'repos.add', 'repos.remove', 'repos.working-copy', 'session.plan'];
/** Ctrl+C, a request to end and the terminal window closing: all stop what is running before leaving. */
const STOP_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];
const EXIT = { CANCELLED: 130, BLOCKED: 2, INCOMPLETE: 2, NOT_RUN: 2, NOT_VERIFIED: 2 };

/** The terminal and the launcher of the Claude enter here: this path and `main` are a contract between versions. */
export async function main(args = process.argv.slice(2)) {
  const controller = new AbortController();
  let interrupt;
  let lock;
  try {
    const { command, options } = parseArguments(args);
    if (command === 'help') { process.stdout.write(CLI_HELP); return; }
    if (command === 'mcp') { await (await import('./mcp.mjs')).serveMcp(); return; }
    const starting = command === 'session.start' && options['dry-run'] !== true;
    const installing = command === 'doctor' && options.install !== undefined;
    const following = starting || (command === 'logs' && options.follow === true);
    if (WRITES.includes(command) || starting || installing) lock = await acquireRunnerLock(dataDir);
    if (lock) await migrateDataDir(dataDir, { lock });
    if (installing || following) {
      interrupt = () => controller.abort();
      for (const signal of STOP_SIGNALS) process.on(signal, interrupt);
      // A closed terminal takes the output with it: that must not end the process before it stops the session.
      process.stdout.on('error', interrupt);
    }
    // Loaded only now: the MCP and the help answer without the weight of every command.
    const { execute } = await import('./entrypoints/cli/execution/execute.mjs');
    const result = await execute(command, options, {
      signal: controller.signal,
      onEvent: async event => {
        // --follow emits one sanitized JSON event per line (NDJSON), including with --json.
        if (!process.stdout.write(JSON.stringify(event) + '\n')) await once(process.stdout, 'drain', { signal: controller.signal });
      },
    });
    process.exitCode = EXIT[result.status] ?? process.exitCode;
    if (following && result.status === 'CANCELLED') return;
    process.stdout.write(options.json ? JSON.stringify(result) + '\n' : humanReport(command, result) ?? JSON.stringify(result, null, 2) + '\n');
  } catch (error) {
    process.stdout.write(JSON.stringify(failureReport(error)) + '\n');
    process.exitCode = 1;
  } finally { for (const signal of interrupt ? STOP_SIGNALS : []) process.off(signal, interrupt); await lock?.release(); }
}
if (process.argv[1] && await realpath(process.argv[1]).catch(() => null) === await realpath(fileURLToPath(import.meta.url))) await main();
