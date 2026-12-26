import { processIdentity } from '../../files/locks/process-identity.mjs';
import { createDiagnosticLineReader } from '../../text/diagnostics/build-diagnostics.mjs';
import { spawn } from '../execution/child/child.mjs';
import { killTree } from './kill-tree.mjs';
import { killOwnedGroup } from './owned-group.mjs';
import { spawnTarget } from '../execution/binary/resolve-binary.mjs';

// Runs as its own process, so an unexpected supervisor disconnect
// also terminates the detached process group it started (including grandchildren).
if (process.env.MR_MFE_GUARDIAN === '1' && typeof process.send === 'function') {
  let child;
  let stopping;
  let cleanupFailed = false;
  let closed = false;
  let childIdentity;
  const running = () => child.exitCode === null && child.signalCode === null;
  // The pid of a child that was not reaped yet cannot belong to another process: no identity probe, which fails on a loaded machine, stands between a stop and its process.
  const endGroup = async () => running() ? killTree(child.pid) : killOwnedGroup(child.pid, await childIdentity);
  const stop = () => {
    if (stopping) return stopping;
    stopping = child?.pid ? endGroup().catch(() => {
      cleanupFailed = true;
      // Nobody waits for a guardian that could not end its process: it leaves, and the supervisor ends the group itself.
      if (running()) process.exit(1);
    }) : Promise.resolve();
    return stopping;
  };
  process.on('disconnect', () => { void stop(); });
  process.on('SIGTERM', () => { void stop(); });
  process.on('SIGINT', () => { void stop(); });
  process.on('message', message => {
    if (message?.type === 'stop') {
      void stop().then(() => { if (!child && process.connected) process.disconnect(); });
      return;
    }
    if (message?.type !== 'start' || child || stopping) return;
    try {
      const target = spawnTarget(message.file, message.args, { env: message.env });
      child = spawn(target.file, target.args, {
        ...target.options, cwd: message.workspace, env: message.env, shell: false,
        detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'],
      });
      childIdentity = new Promise(resolve => {
        child.once('spawn', () => resolve(processIdentity(child.pid).catch(() => null)));
        child.once('error', () => resolve(null));
      });
      const readers = Object.fromEntries(['stdout', 'stderr'].map(stream => [stream, createDiagnosticLineReader()]));
      for (const stream of ['stdout', 'stderr']) child[stream].on('data', chunk => {
        if (!process.connected) return;
        process.send({ type: 'output', stream, bytes: chunk.length });
        const lines = readers[stream].push(chunk);
        if (lines.length) process.send({ type: 'diagnostic', stream, lines });
      });
      child.once('spawn', () => { if (process.connected) process.send({ type: 'started', pid: child.pid }); });
      child.once('error', () => { process.exitCode = 1; });
      child.once('close', async (code, signal) => {
        if (closed) return;
        closed = true;
        for (const stream of ['stdout', 'stderr']) {
          const line = readers[stream].finish();
          if (line !== null && process.connected) process.send({ type: 'diagnostic', stream, lines: [line] });
        }
        if (stopping) await stopping;
        // A terminated Angular parent may have left workers in its process group.
        else if (process.platform !== 'win32' && child.pid) {
          try { await killOwnedGroup(child.pid, await childIdentity); } catch { cleanupFailed = true; }
        }
        if (process.connected) process.send({ type: 'exit', code, signal, cleanupFailed }, () => process.disconnect());
        process.exitCode = !cleanupFailed && (stopping || code === 0) ? 0 : 1;
      });
    } catch {
      process.exitCode = 1;
      if (process.connected) process.disconnect();
    }
  });
}
