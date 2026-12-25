import {execFile}from'node:child_process';import{promisify}from'node:util';import{mkdir,readFile,writeFile}from'node:fs/promises';import path from'node:path';import os from'node:os';
import{resolveBinary}from'../../src/shared/process/execution/resolve-binary.mjs';import{dataDir}from'../../src/shared/files/paths.mjs';
const exec=promisify(execFile),app=process.argv[2],node=await resolveBinary('node');if(!app?.endsWith('.app'))throw new Error('ARGUMENT_INVALID');await mkdir(dataDir,{recursive:true});
const samples=[];
for(let index=0;index<5;index++){
 const env={...process.env,MR_DATA_DIR:dataDir};delete env.MR_E2E_PROJECT_DIR;
 const{stdout}=await exec(node,['scripts/verification/smoke-installed.mjs',app],{env,timeout:45000,maxBuffer:2e6});const result=JSON.parse(stdout.trim().split('\n').at(-1));
 const report=JSON.parse(await readFile(result.evidence));if(report.result!=='LOCAL_SMOKE_PASS')throw new Error('STARTUP_SMOKE_FAILED');
 samples.push({controlsReadyMs:report.controlsReadyMs,coreReadyMs:report.coreReadyMs,evidence:result.evidence});
}
const p95=values=>[...values].sort((a,b)=>a-b)[Math.ceil(values.length*.95)-1];
const report={status:'MEASURED',profile:{cpu:os.cpus()[0].model,arch:process.arch,os:os.release(),memory:os.totalmem(),samples:5,freshUserDataEachRun:true,filesystemCache:'OS_MANAGED',method:'Installed app from DMG; CDP renderer control and real core IPC readiness'},controlsP95Ms:p95(samples.map(s=>s.controlsReadyMs)),coreP95Ms:p95(samples.map(s=>s.coreReadyMs)),samples,limitations:['Five process-cold launches only; not an OS reboot or clean physical machine','Other performance budgets are independent']};
report.budget=report.controlsP95Ms<=3000&&report.coreP95Ms<=3000?'PASS_MAC_ARM64_PROFILE':'FAIL_MAC_ARM64_PROFILE';await writeFile(path.join(dataDir,'installed-startup-proof.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
