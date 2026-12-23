#!/usr/bin/env node
import { dataDir } from './shared/files/paths.mjs';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { constants } from 'node:fs';
import { open, readFile, realpath, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { once } from 'node:events';
import Ajv from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { RunnerError, requireCondition } from './shared/domain/errors.mjs';
import { errorMessages } from './shared/domain/error-messages.mjs';
import { listSessions, readSession, stopSession, reconcileOrphanSessions } from './contexts/sessions/application/session.mjs';
import { nativeCapabilities } from './contexts/build/infrastructure/native/capabilities.mjs';
import { ownedPath } from './shared/files/owned-paths.mjs';
import { createLogStore, shownLog } from './contexts/observation/infrastructure/logs/log-store.mjs';
import { getSettings } from './contexts/settings/infrastructure/settings.mjs';
import { inspectGitSource, listGitBranches } from './contexts/source/infrastructure/git-sources.mjs';
import { installNodeRuntime } from './contexts/toolchain/infrastructure/node-runtime.mjs';
import { doctorHost } from './contexts/prerequisites/application/doctor.mjs';
import { ANDROID_USER_CHOICE } from './contexts/devices/infrastructure/android/android-profiles.mjs';
import { createShares } from './contexts/device-route/application/share.mjs';
import { listRepositories, findRepository, removeRepository } from './contexts/projects/application/catalog.mjs';
import { addRepository } from './contexts/projects/application/register-project.mjs';
import { registerWorkingCopy } from './contexts/projects/application/working-copies.mjs';
import { planner } from './planner.mjs';
import { createSessionCoordinator } from './contexts/sessions/application/start-session.mjs';
import { acquireRunnerLock } from './shared/files/runner-lock.mjs';
import { migrateDataDir } from './contexts/housekeeping/infrastructure/data-migrations.mjs';
import { inspectRepositoryPath } from './contexts/projects/application/inspect-projects.mjs';
import { draftProjectContract } from './contexts/projects/application/draft-project-contract.mjs';
import { pruneCache } from './contexts/housekeeping/application/cache-prune.mjs';
import { REMOVABLE_GROUPS } from './shared/domain/disk-groups.mjs';
import { CLI_HELP } from './cli-help.mjs';

export const runnerRoot = fileURLToPath(new URL('../', import.meta.url)).replace(/\/$/, '');
const logSchema = JSON.parse(await readFile(new URL('./contracts/log-event.schema.json', import.meta.url), 'utf8'));
const logValidator = new Ajv();
addFormats(logValidator);
const validLogEvent = logValidator.compile(logSchema);
const FOLLOW_INTERVAL_MS = 200;
const FOLLOW_READ_BYTES = 64 * 1024;
const FOLLOW_LINE_BYTES = 1024 * 1024;
const FOLLOW_HISTORY_BYTES = 8 * 1024 * 1024;

async function followV5Logs({ sessionRoot, sessionId, channel, severity, limit, maxBytes, signal, emit }) {
  const cursors = new Map();
  const initial = [];
  let initialBytes = 0;
  async function scan(consume) {
    const seen = new Set();
    for (const name of ['events.previous.jsonl', 'events.jsonl']) {
      if (signal?.aborted) break;
      let handle;
      try {
        const file = await ownedPath(sessionRoot, name, { existing: true });
        handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
        const info = await handle.stat();
        requireCondition(info.isFile() && info.nlink === 1, 'PATH_ESCAPE');
        if (info.size > maxBytes) continue;
        const key = `${info.dev}:${info.ino}`;
        seen.add(key);
        let cursor = cursors.get(key);
        if (!cursor) {
          cursor = { offset: 0, pending: Buffer.alloc(0), dropping: false };
          cursors.set(key, cursor);
        } else if (info.size < cursor.offset) {
          cursor.offset = 0;
          cursor.pending = Buffer.alloc(0);
          cursor.dropping = false;
        }
        while (!signal?.aborted && cursor.offset < info.size) {
          const chunk = Buffer.allocUnsafe(Math.min(FOLLOW_READ_BYTES, info.size - cursor.offset));
          const { bytesRead } = await handle.read(chunk, 0, chunk.length, cursor.offset);
          if (bytesRead === 0) break;
          cursor.offset += bytesRead;
          let start = 0;
          while (start < bytesRead) {
            const end = chunk.indexOf(10, start);
            const piece = chunk.subarray(start, end === -1 || end >= bytesRead ? bytesRead : end);
            if (!cursor.dropping) {
              if (cursor.pending.length + piece.length > FOLLOW_LINE_BYTES) {
                cursor.pending = Buffer.alloc(0);
                cursor.dropping = true;
              } else cursor.pending = Buffer.concat([cursor.pending, piece]);
            }
            if (end === -1 || end >= bytesRead) break;
            if (!cursor.dropping && cursor.pending.length) {
              let event;
              try { event = JSON.parse(cursor.pending.toString('utf8')); } catch { /* Ignore unfinished/invalid records. */ }
              if (event && validLogEvent(event) && event.sessionId === sessionId &&
                  (!channel || event.channel === channel) && (!severity || event.severity === severity)) {
                // Match the store's security boundary: HTTP messages contain only safe metadata.
                const safe = shownLog(event);
                await consume(safe);
              }
            }
            cursor.pending = Buffer.alloc(0);
            cursor.dropping = false;
            start = end + 1;
          }
        }
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      } finally { await handle?.close(); }
    }
    for (const key of cursors.keys()) if (!seen.has(key)) cursors.delete(key);
  }

  try {
    await scan(event => {
      const bytes = Buffer.byteLength(JSON.stringify(event));
      initial.push({ event, bytes });
      initialBytes += bytes;
      while (initial.length > limit || initialBytes > FOLLOW_HISTORY_BYTES) {
        initialBytes -= initial.shift().bytes;
      }
    });
    for (const item of initial) { if (signal?.aborted) break; await emit(item.event); }
    while (!signal?.aborted) {
      try { await delay(FOLLOW_INTERVAL_MS, undefined, { signal }); }
      catch (error) { if (signal?.aborted && error.name === 'AbortError') break; throw error; }
      await scan(emit);
    }
  } catch (error) {
    if (!(signal?.aborted && error.name === 'AbortError')) throw error;
  }
  return { status: 'CANCELLED' };
}

export function parseArguments(args) {
  const strings = ['host', 'variant', 'stage', 'platform', 'session', 'channel', 'severity', 'source', 'ref', 'match', 'limit', 'device', 'android-user', 'install', 'path', 'repo', 'branch', 'app', 'plan-digest', 'max-age-days', 'groups'];
  let parsed;
  try { parsed = parseArgs({ args, options: { ...Object.fromEntries(strings.map(key => [key, { type: 'string' }])), json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }, share: { type: 'boolean' }, follow: { type: 'boolean' }, yes: { type: 'boolean' }, 'dry-run': { type: 'boolean' }, checkout: { type: 'string', multiple: true }, 'link': { type: 'string', multiple: true } }, allowPositionals: true, strict: true }); }
  catch { throw new RunnerError('ARGUMENT_INVALID'); }
  const command = parsed.positionals.length === 2 && ['repos', 'session', 'projects', 'cache', 'config'].includes(parsed.positionals[0])
    ? parsed.positionals.join('.') : parsed.positionals.length === 1 ? parsed.positionals[0] : '';
  if (parsed.values.help || command === 'help' || args.length === 0) return { command: 'help', options: {} };
  requireCondition(['doctor', 'mcp', 'logs', 'branches', 'repos.list', 'repos.add', 'repos.remove', 'repos.working-copy', 'repos.contract', 'projects.inspect', 'projects.draft', 'session.list', 'session.stop', 'session.plan', 'session.start', 'cache.prune', 'config.export', 'config.import'].includes(command), 'COMMAND_INVALID');
  requireCondition(command === 'logs' || parsed.values.follow === undefined, 'ARGUMENT_INVALID');
  if (command.startsWith('repos.')) {
    const allowed = { 'repos.list': ['json'], 'repos.add': ['json', 'path', 'app'], 'repos.remove': ['json', 'repo'], 'repos.working-copy': ['json', 'repo', 'branch'],
      'repos.contract': ['json', 'repo', 'source', 'ref'] }[command];
    requireCondition(Object.keys(parsed.values).every(key => allowed.includes(key)), 'ARGUMENT_INVALID');
  }
  if (command.startsWith('session.')) {
    const allowed = { 'session.list': ['json'], 'session.stop': ['json', 'session'], 'session.plan': ['json', 'repo', 'ref', 'stage', 'platform', 'variant', 'source', 'device', 'android-user', 'link'],
      'session.start': ['json', 'share', 'repo', 'ref', 'stage', 'platform', 'variant', 'source', 'device', 'android-user', 'link', 'plan-digest', 'dry-run'] }[command];
    requireCondition(Object.keys(parsed.values).every(key => allowed.includes(key)), 'ARGUMENT_INVALID');
  }
  if (command === 'cache.prune') requireCondition(Object.keys(parsed.values).every(key => ['json', 'groups', 'max-age-days', 'dry-run'].includes(key)) && (parsed.values.groups === undefined || parsed.values.groups.split(',').every(group => REMOVABLE_GROUPS.includes(group))), 'ARGUMENT_INVALID');
  requireCondition(parsed.values['max-age-days'] === undefined || /^[1-9]\d{0,3}$/.test(parsed.values['max-age-days']), 'ARGUMENT_INVALID');
  if (command.startsWith('config.')) requireCondition(Object.keys(parsed.values).every(key => ({ 'config.export': ['json', 'path'], 'config.import': ['json', 'path', 'checkout', 'yes'] })[command].includes(key)), 'ARGUMENT_INVALID');
  requireCondition(command === 'config.import' || parsed.values.checkout === undefined, 'ARGUMENT_INVALID');
  requireCondition(command === 'cache.prune' || (parsed.values.groups === undefined && parsed.values['max-age-days'] === undefined), 'ARGUMENT_INVALID');
  if (command === 'projects.inspect') requireCondition(Object.keys(parsed.values).every(key => ['json', 'path', 'branch'].includes(key)), 'ARGUMENT_INVALID');
  if (command === 'projects.draft') requireCondition(Object.keys(parsed.values).every(key => ['json', 'path'].includes(key)), 'ARGUMENT_INVALID');
  return { command, options: parsed.values };
}
export function sourceRoots(options) {
  const ids = new Set([...Object.keys(process.env).filter(key => key !== 'MR_DATA_DIR' && /^MR_[A-Z0-9]+_DIR$/.test(key)).map(key => key.slice(3, -4).toLowerCase()), ...Object.keys(options).filter(key => key.endsWith('-root')).map(key => key.slice(0, -5))]);
  return Object.fromEntries([...ids].map(id => [id, path.resolve(options[id + '-root'] ?? process.env['MR_' + id.toUpperCase() + '_DIR'])]));
}
export async function installNodeFromCli(options, { install = installNodeRuntime, signal } = {}) {
  const match = /^node@(\d+\.\d+\.\d+)$/.exec(options.install ?? '');
  requireCondition(match, 'ARGUMENT_INVALID');
  requireCondition(options.yes === true, 'NODE_RUNTIME_MISSING', { version: match[1] });
  try { await install(match[1], { signal }); }
  catch (error) { if (signal?.aborted) return { id: 'node', version: match[1], status: 'CANCELLED' }; throw error; }
  return { id: 'node', version: match[1], status: 'INSTALLED' };
}
export async function sessionIntent(options) {
  requireCondition(typeof options.repo === 'string' && typeof options.stage === 'string', 'ARGUMENT_INVALID');
  const source = options.source ?? 'branch';
  requireCondition(['local', 'branch'].includes(source), 'ARGUMENT_INVALID');
  const mode = source === 'local' ? 'local' : 'ref';
  requireCondition(options['android-user'] === undefined || ANDROID_USER_CHOICE.test(options['android-user']), 'ARGUMENT_INVALID');
  const repository = await findRepository(dataDir, options.repo, { optional: true });
  const ref = mode === 'local' ? undefined : options.ref ?? repository?.defaultBranch;
  requireCondition(mode !== 'local' || options.ref === undefined, 'ARGUMENT_INVALID');
  return { repositoryId: options.repo, stage: options.stage, platform: options.platform ?? 'web', variant: options.variant ?? '', sourceMode: mode, ...(ref ? { ref } : {}), ...(options.device ? { device: options.device } : {}),
    ...(options['android-user'] ? { androidUser: options['android-user'] } : {}),
    // <projeto>[@<ref>]: sem @ é a pasta do projeto.
    ...(options.link ? { links: options.link.map(text => { const [repositoryId, ...ref] = text.split('@'); return ref.length ? { repositoryId, sourceMode: 'ref', ref: ref.join('@') } : { repositoryId, sourceMode: 'local' }; }) } : {}) };
}
export async function execute(command, options, { signal, onEvent, secretBridge } = {}) {
  if (options.install !== undefined) { requireCondition(command === 'doctor', 'ARGUMENT_INVALID'); return installNodeFromCli(options, { signal }); }
  if (command === 'cache.prune') return pruneCache({ groups: options.groups?.split(','), dryRun: options['dry-run'] === true, maxAgeDays: options['max-age-days'] === undefined ? null : Number(options['max-age-days']) });
  if (command === 'config.export') {
    const skipped = [];
    const document = await (await import('./contexts/projects/application/config-transfer.mjs')).exportConfiguration({ skipped });
    const left = skipped.map(item => ({ ...item, message: errorMessages[item.code] }));
    if (options.path === undefined) {
      if (left.length) process.stderr.write(`${JSON.stringify({ skipped: left })}\n`);
      return document;
    }
    await writeFile(options.path, `${JSON.stringify(document, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    return { exported: true, path: options.path, projects: document.projects.length, ...(left.length ? { skipped: left } : {}) };
  }
  if (command === 'config.import') {
    requireCondition(typeof options.path === 'string', 'ARGUMENT_INVALID');
    const transfer = await import('./contexts/projects/application/config-transfer.mjs');
    const document = await transfer.readConfigFile(options.path);
    // Without --yes only the plan is shown; applying keeps every local value (the UI offers per-field choice).
    if (options.yes !== true) return transfer.planImport({ document });
    const paths = Object.fromEntries((options.checkout ?? []).map(value => {
      const at = value.indexOf('='); requireCondition(at > 0 && at < value.length - 1, 'ARGUMENT_INVALID');
      return [value.slice(0, at), value.slice(at + 1)];
    }));
    return transfer.applyImport({ document, choices: { paths } });
  }
  if (command === 'repos.list') return { repositories: (await listRepositories(undefined, { withBroken: true })).map(item => item.problem ? { ...item, message: errorMessages[item.problem] } : item) };
  if (command === 'repos.add') { requireCondition(typeof options.path === 'string', 'ARGUMENT_INVALID'); return addRepository(options.path, dataDir, options.app); }
  if (command === 'repos.working-copy') { requireCondition(typeof options.repo === 'string', 'ARGUMENT_INVALID'); return registerWorkingCopy(options.repo, dataDir, options.branch); }
  if (command === 'repos.remove') { requireCondition(typeof options.repo === 'string', 'ARGUMENT_INVALID'); return removeRepository(options.repo); }
  if (command === 'repos.contract') {
    requireCondition(typeof options.repo === 'string' && ['local', 'branch', undefined].includes(options.source), 'ARGUMENT_INVALID');
    const local = options.source === 'local';
    requireCondition(!local || options.ref === undefined, 'ARGUMENT_INVALID');
    const ref = local ? undefined : options.ref ?? (await findRepository(dataDir, options.repo))?.defaultBranch;
    return (await import('./contexts/projects/application/contract-file.mjs')).readProjectContract({ repositoryId: options.repo, sourceMode: local ? 'local' : 'ref', ...(ref ? { ref } : {}) });
  }
  if (command === 'projects.inspect') return inspectRepositoryPath(options.path, options.branch ?? 'HEAD');
  if (command === 'projects.draft') { requireCondition(typeof options.path === 'string', 'ARGUMENT_INVALID'); return draftProjectContract(path.resolve(options.path)); }
  if (command === 'session.list') return { sessions: await listSessions(dataDir) };
  if (command === 'session.stop') { requireCondition(typeof options.session === 'string', 'ARGUMENT_INVALID'); return stopSession(dataDir, options.session); }
  if (command === 'session.plan') return planner(await sessionIntent(options));
  if (command === 'session.start') {
    requireCondition(/^[a-f0-9]{64}$/.test(options['plan-digest'] ?? ''), 'ARGUMENT_INVALID');
    const intent = await sessionIntent(options);
    // Dry-run checks only CLI inputs. Real preflight can materialize temporary state and
    // Start verifies the digest; neither operation may happen in a no-write dry-run.
    if (options['dry-run']) return { status: 'NOT_RUN', reason: 'DRY_RUN', preflight: 'NOT_VERIFIED' };
    await reconcileOrphanSessions(dataDir);
    const coordinator = createSessionCoordinator({ planner });
    const { stop, ...session } = await coordinator.start(intent, { planDigest: options['plan-digest'], signal });
    await onEvent?.(session);
    // LAN exposure only on explicit --share; it ends with the session.
    const shares = createShares();
    try {
      if (options.share) {
        try { await onEvent?.({ share: await shares.start(session, () => coordinator.get(session.id)?.state === 'RUNNING') }); }
        catch (error) { await stop(); throw error; }
      }
      // Hold the session until Ctrl-C or until the dev server leaves RUNNING.
      while (!signal?.aborted && coordinator.get(session.id)?.state === 'RUNNING') {
        await delay(1000, undefined, { signal }).catch(() => {});
      }
    } finally { await shares.stopAll(); }
    return coordinator.get(session.id)?.state === 'RUNNING' ? stop() : coordinator.get(session.id);
  }
  if (command === 'logs') {
    const session = await readSession(dataDir, options.session);
    // Sessions v1 (session.json) have no sanitized log store; never follow or read them.
    requireCondition(session.state.schemaVersion !== 1, 'LOG_QUERY_INVALID');
    requireCondition(!options.channel || ['runner', 'build', 'console', 'http', 'analytics', 'android', 'ios'].includes(options.channel), 'LOG_CHANNEL_INVALID');
    requireCondition(!options.severity || ['trace', 'debug', 'info', 'warn', 'error', 'fatal'].includes(options.severity), 'LOG_QUERY_INVALID');
    const limit = options.limit === undefined ? 1000 : Number(options.limit);
    requireCondition(Number.isSafeInteger(limit) && limit >= 1 && limit <= 1000, 'LOG_QUERY_INVALID');
    const { logMaxBytes } = await getSettings();
    if (options.follow) return followV5Logs({
      sessionRoot: session.root, sessionId: options.session, channel: options.channel,
      severity: options.severity, limit, maxBytes: logMaxBytes, signal,
      emit: onEvent ?? (event => process.stdout.write(JSON.stringify(event) + '\n')),
    });
    const store = createLogStore({ sessionRoot: session.root, sessionId: options.session, maxBytes: logMaxBytes });
    try { return { events: await store.query({ channel: options.channel, severity: options.severity, limit }) }; }
    finally { await store.close(); }
  }
  const roots = sourceRoots(options);
  if (command === 'branches') {
    const ids = options.host ? [options.host] : Object.keys(roots);
    requireCondition(ids.every(id => roots[id]), 'UNSUPPORTED_PROFILE');
    const match = options.match ?? '';
    requireCondition(match.length <= 100, 'BRANCH_FILTER_INVALID');
    const limit = Number(options.limit ?? 20);
    requireCondition(Number.isInteger(limit) && limit >= 1 && limit <= 100, 'BRANCH_LIMIT_INVALID');
    const sources = [];
    for (const id of ids) {
      const result = await listGitBranches(id, roots[id]);
      const filter = branch => branch.toLowerCase().includes(match.toLowerCase());
      const local = result.local.filter(filter), cachedOrigin = result.cachedOrigin.filter(filter);
      sources.push({ ...result, local: local.slice(0, limit), cachedOrigin: cachedOrigin.slice(0, limit),
        totals: { local: local.length, cachedOrigin: cachedOrigin.length }, truncated: local.length > limit || cachedOrigin.length > limit });
    }
    return { status: 'INSPECTED', sources, note: 'CACHED_ORIGIN_BRANCHES_NOT_FETCHED' };
  }
  if (command === 'doctor') {
    const workspaces = [];
    for (const id of Object.keys(roots)) {
      const source = await inspectGitSource(id, roots[id], options).catch(() => ({ status: 'UNAVAILABLE' }));
      workspaces.push({ id, gitSource: source });
    }
    return { status: 'INSPECTED', execution: 'NOT_RUN', workspaces, prerequisites: await doctorHost({ secretBridge }), native: await nativeCapabilities() };
  }
  throw new RunnerError('COMMAND_INVALID');
}
const mark = { ok: '✓', warn: '!', pending: '…' };
/** Checklist text for the commands people read; every other result stays JSON. */
export function humanReport(command, result) {
  const items = command === 'doctor' ? result?.prerequisites : command === 'session.plan' ? result?.items : null;
  if (!Array.isArray(items)) return null;
  const lines = items.map(item => {
    const head = `${mark[item.status] ?? '✗'} ${item.message ?? item.id}`;
    const help = item.status === 'ok' ? [] : [item.action && `    → ${item.action}`, item.prerequisite?.url && `    ${item.prerequisite.url}`].filter(Boolean);
    return [head, ...help].join('\n');
  });
  const summary = command === 'session.plan'
    ? `Plano: ${result.status}${result.planDigest ? `\nPara iniciar: mobile-runner session start <mesmas opções> --plan-digest ${result.planDigest}` : ''}`
    : `${items.filter(item => !['ok', 'warn'].includes(item.status)).length} pendente(s). Detalhes: mobile-runner doctor --json`;
  return `${lines.join('\n')}\n\n${summary}\n`;
}

export async function main(args = process.argv.slice(2)) {
  const controller = new AbortController();
  let interrupt;
  let lock;
  try {
    const { command, options } = parseArguments(args);
    if (command === 'help') { process.stdout.write(CLI_HELP); return; }
    if (command === 'mcp') { await (await import('./mcp.mjs')).serveMcp(); return; }
    if (['cache.prune', 'repos.add', 'repos.remove', 'repos.working-copy', 'session.plan'].includes(command) ||
        (command === 'session.start' && options['dry-run'] !== true) ||
        (command === 'doctor' && options.install !== undefined)) lock = await acquireRunnerLock(dataDir);
    if (lock) await migrateDataDir(dataDir, { lock });
    const following = (command === 'logs' && options.follow === true) || (command === 'session.start' && options['dry-run'] !== true);
    if ((command === 'doctor' && options.install !== undefined) || following) {
      interrupt = () => controller.abort(); process.on('SIGINT', interrupt);
    }
    const result = await execute(command, options, {
      signal: controller.signal,
      onEvent: async event => {
        // --follow emits one sanitized JSON event per line (NDJSON), including with --json.
        if (!process.stdout.write(JSON.stringify(event) + '\n')) await once(process.stdout, 'drain', { signal: controller.signal });
      },
    });
    if (following && result.status === 'CANCELLED') { process.exitCode = 130; return; }
    process.stdout.write(options.json ? JSON.stringify(result) + '\n' : humanReport(command, result) ?? JSON.stringify(result, null, 2) + '\n');
    if (result.status === 'CANCELLED') process.exitCode = 130;
    if (['BLOCKED', 'INCOMPLETE', 'NOT_RUN', 'NOT_VERIFIED'].includes(result.status)) process.exitCode = 2;
  } catch (error) {
    // Never print raw OS errors, arguments, URL values or child output.
    const failure = error instanceof RunnerError;
    // The catalog sentence names the action; `reason` is the detected package manager (static inspection value).
    const message = failure ? (['ARGUMENT_INVALID', 'COMMAND_INVALID'].includes(error.code) ? `${errorMessages[error.code]} Rode o comando com --help para ver o uso correto.` : errorMessages[error.code]) : undefined;
    const reason = failure && error.code === 'PACKAGE_LAYOUT_UNSUPPORTED' && typeof error.details?.reason === 'string' ? `Detectado: ${error.details.reason}.` : undefined;
    process.stdout.write(JSON.stringify({ status: 'FAILED', code: failure ? error.code : 'RUNNER_IO_FAILURE', ...(message ? { message } : {}), ...(reason ? { detail: reason } : {}), ...(error instanceof RunnerError && Array.isArray(error.details?.prerequisites) ? { prerequisites: error.details.prerequisites } : {}) }) + '\n');
    process.exitCode = 1;
  } finally { if (interrupt) process.off('SIGINT', interrupt); await lock?.release(); }
}
if (process.argv[1] && await realpath(process.argv[1]).catch(() => null) === await realpath(fileURLToPath(import.meta.url))) await main();
