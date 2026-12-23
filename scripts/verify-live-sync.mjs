import { mkdtemp, mkdir, writeFile, readFile, rename, rm, lstat } from 'node:fs/promises';
import path from 'node:path';
import { createSession, transition } from '../src/contexts/sessions/application/session.mjs';
import { copySnapshot } from '../src/contexts/source/infrastructure/snapshot.mjs';
import { startLiveSync } from '../src/contexts/source/infrastructure/live-sync.mjs';
import { productRoot as runnerRoot } from '../src/shared/files/paths.mjs';
import { writePrivate } from '../src/shared/files/owned-paths.mjs';

const src = await mkdtemp(path.join(runnerRoot, '.runner/live-source-'));
const session = await createSession(runnerRoot);
const report = { sessionId: session.state.id, status: 'NOT_VERIFIED', checks: [] };
let watcher;
try {
  await mkdir(path.join(src, 'src'), { recursive: true });
  await writeFile(path.join(src, 'src', 'view.ts'), 'export const value = "before";\n');
  await transition(session, 'STAGING');
  const copy = await copySnapshot({ source: src, sessionRoot: session.root, name: 'fixture', cow: true, quotaBytes: 1024 ** 2, reserveBytes: 1024 ** 2 });
  const dest = path.join(session.root, 'workspaces', 'fixture', 'src');
  const events = [];
  watcher = await startLiveSync({ sourceRoot: src, sessionRoot: session.root, workspace: 'fixture', initialPaths: copy.trackedPaths, debounceMs: 80,
    onChange: async change => events.push({ relative: change.relative, kind: change.kind }),
    onIssue: async issue => events.push({ error: issue.eventCode }) });
  await writeFile(path.join(src, 'src', 'view.ts'), 'export const value = "after";\n');
  await new Promise(resolve => setTimeout(resolve, 350));
  await watcher.flush();
  if ((await readFile(path.join(dest, 'view.ts'), 'utf8')) !== 'export const value = "after";\n') {
    console.log('WATCH_DIAGNOSTICS', JSON.stringify({ events, state: watcher.state }));
    throw Error('CHANGE_NOT_SYNCED');
  }
  report.checks.push('EDIT_SYNCED');
  await rename(path.join(src, 'src', 'view.ts'), path.join(src, 'src', 'renamed.ts'));
  await new Promise(resolve => setTimeout(resolve, 450));
  await watcher.flush();
  try { await lstat(path.join(dest, 'view.ts')); throw Error('DELETE_NOT_SYNCED'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if ((await readFile(path.join(dest, 'renamed.ts'), 'utf8')) !== 'export const value = "after";\n') throw Error('RENAME_NOT_SYNCED');
  report.checks.push('RENAME_DELETE_SYNCED');
  report.status = watcher.state.failed === 0 && watcher.state.applied >= 2 ? 'PASS' : 'NOT_VERIFIED';
  report.events = events.length; report.applied = watcher.state.applied; report.removed = watcher.state.removed;
  report.sourceOriginalHasExpectedContent = (await readFile(path.join(src, 'src', 'renamed.ts'), 'utf8')) === 'export const value = "after";\n';
  console.log(JSON.stringify({ status: report.status, checks: report.checks, applied: report.applied, removed: report.removed,
    sourceOriginalHasExpectedContent: report.sourceOriginalHasExpectedContent }));
} catch (error) {
  report.reason = /^[A-Z_]+$/.test(error.message) ? error.message : error.code ?? 'LIVE_SYNC_PROOF_FAILED';
  console.log(JSON.stringify({ status: report.status, reason: report.reason }));
} finally {
  await watcher?.stop();
  await writePrivate(session.root, 'reports/live-sync.json', JSON.stringify(report));
  await transition(session, report.status === 'PASS' ? 'STOPPED' : 'FAILED');
  await rm(src, { recursive: true, force: true });
  if (report.status !== 'PASS') process.exitCode = 1;
}
