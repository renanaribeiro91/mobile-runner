import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { productRoot as runnerRoot } from '../src/shared/files/paths.mjs';
import { createSession, transition } from '../src/contexts/sessions/application/session.mjs';
import { copySnapshot } from '../src/contexts/source/infrastructure/snapshot.mjs';
import { inspectGitSource } from '../src/contexts/source/infrastructure/git-sources.mjs';
import { startLiveSync } from '../src/contexts/source/infrastructure/live-sync.mjs';
import { writePrivate } from '../src/shared/files/owned-paths.mjs';

const exec = promisify(execFile);
const root = await mkdtemp(path.join(runnerRoot, '.runner/branch-switch-source-'));
const session = await createSession(runnerRoot);
const report = {sessionId:session.state.id,status:'NOT_VERIFIED'};
let watcher;
async function git(...args) { await exec('/usr/bin/git',['-C',root,...args],{env:{PATH:'/usr/bin:/bin',HOME:root,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'}}); }
try {
  await git('init','-b','main');
  await writeFile(path.join(root,'demo.ts'),'export const state = "old";\n');
  await git('add','demo.ts');
  await git('-c','user.name=Runner','-c','user.email=runner@example.invalid','commit','-m','initial');
  const baseline = await inspectGitSource('fixture',root,{});
  await transition(session,'STAGING');
  const snapshot = await copySnapshot({source:root,sessionRoot:session.root,name:'fixture',excludes:['.git'],quotaBytes:1024**2,reserveBytes:1024**2,cow:true});
  const observed=[];
  watcher = await startLiveSync({sourceRoot:root,sessionRoot:session.root,workspace:'fixture',excludes:['.git'],
    initialPaths:snapshot.trackedPaths,expectedGit:baseline,
    onIssue:async event=>observed.push(event.eventCode)});
  await git('switch','-c','new-branch');
  await writeFile(path.join(root,'demo.ts'),'export const state = "changed";\n');
  await new Promise(resolve=>setTimeout(resolve,380));
  await watcher.flush();
  const shadow = await readFile(path.join(session.root,'workspaces/fixture/demo.ts'),'utf8');
  report.status = watcher.state.status === 'SOURCE_BRANCH_CHANGED' &&
    observed.includes('LIVE_SOURCE_BRANCH_CHANGED') &&
    shadow === 'export const state = "old";\n' ? 'PASS' : 'NOT_VERIFIED';
  console.log(JSON.stringify({status:report.status,quarantine:watcher.state.status,
    branchChangeDetected:observed.includes('LIVE_SOURCE_BRANCH_CHANGED'),
    shadowStillPinned:shadow.includes('old')}));
} catch(error) {
  report.reason = error.code ?? 'BRANCH_SWITCH_NOT_VERIFIED';
  console.log(JSON.stringify({status:report.status,reason:report.reason}));
} finally {
  await watcher?.stop();
  await writePrivate(session.root,'reports/live-branch-switch.json',JSON.stringify(report));
  await transition(session,report.status==='PASS'?'STOPPED':'FAILED');
  await rm(root,{recursive:true,force:true});
  if(report.status!=='PASS')process.exitCode=1;
}
