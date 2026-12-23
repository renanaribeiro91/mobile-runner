import { mkdtemp,mkdir,writeFile,symlink,readFile,lstat,rm,access } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { productRoot as runnerRoot } from '../src/shared/files/paths.mjs';
import { createSession,transition } from '../src/contexts/sessions/application/session.mjs';
import { copySnapshot } from '../src/contexts/source/infrastructure/snapshot.mjs';
import path from 'node:path';
const source=await mkdtemp(path.join(runnerRoot,'.runner/clone-cow-source-'));
const session=await createSession(runnerRoot);
let outcome={status:'NOT_VERIFIED'};
try{
  await mkdir(path.join(source,'node_modules/pkg'),{recursive:true});
  await mkdir(path.join(source,'node_modules/.bin'),{recursive:true});
  for(let i=0;i<400;i++)await writeFile(path.join(source,'node_modules/pkg','chunk-'+i+'.txt'),'original immutable package payload '+i);
  await symlink('pkg',path.join(source,'node_modules/pkg-alias'));
  await symlink('../pkg/chunk-0.txt',path.join(source,'node_modules/.bin/test-cli'));
  await writeFile(path.join(source,'app.js'),'real-host-placeholder');
  await transition(session,'STAGING');
  const started=performance.now();
  const result=await copySnapshot({source,sessionRoot:session.root,name:'fixture',excludes:['node_modules/.bin'],quotaBytes:1024**2,reserveBytes:1024**2});
  const elapsedMs=Math.round(performance.now()-started);
  const copy=path.join(session.root,'workspaces/fixture');
  const alias=await lstat(path.join(copy,'node_modules/pkg-alias'));
  let binRemoved=false;
  try{await access(path.join(copy,'node_modules/.bin'));}catch(e){binRemoved=e.code==='ENOENT';}
  const correct=(await readFile(path.join(copy,'node_modules/pkg/chunk-399.txt'),'utf8'))==='original immutable package payload 399';
  outcome={status:alias.isSymbolicLink()&&correct&&binRemoved?'PASS':'FAILED',elapsedMs,entries:result.entries,copyStrategy:result.copyStrategy,aliasRebased:alias.isSymbolicLink(),binRemoved};
  console.log(JSON.stringify(outcome));
}catch(error){outcome={status:'FAILED',reason:error?.code??'CLONE_FAILED'};console.log(JSON.stringify(outcome));}
finally{await transition(session,outcome.status==='PASS'?'STOPPED':'FAILED');await rm(source,{recursive:true,force:true});if(outcome.status!=='PASS')process.exitCode=1;}
