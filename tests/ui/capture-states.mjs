import { createRequire } from 'node:module';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const repo = path.resolve(import.meta.dirname, '../..');
const output = path.join(repo, 'tests/ui/evidence/2026-11-14');
await mkdir(output, { recursive: true });
const require = createRequire(path.join(repo, 'package.json'));
const { _electron: electron } = require('@playwright/test');
const { createServer } = await import(pathToFileURL(require.resolve('vite')).href);
const work = await mkdtemp(path.join(os.tmpdir(), 'mr-ui-conditional-'));
const fakeCore = [
  'import { readFileSync } from "node:fs";',
  'const interactive = {id:"11111111-1111-4111-8111-111111111111", repositoryId:"interactive.device",state:"APP_READY",stage:"dsv",platform:"android",device:"Android de demonstração",screen:"interactive",createdAt:"2026-11-14T02:00:00Z"};',
  'const mirror = {id:"22222222-2222-4222-8222-222222222222",repositoryId:"mirror.device",state:"APP_READY",stage:"dsv",platform:"ios",device:"iPhone de demonstração",screen:"interactive",deviceRequests:1,createdAt:"2026-11-14T02:00:00Z"};',
  'process.parentPort.on("message", ({ data: { id, channel, payload } }) => {',
  ' try {',
  ' let result;',
  ' if (channel === "settings.get") result = {};',
  ' else if (channel === "doctor.run") result = { prerequisites:[] };',
  ' else if (channel === "catalog.list") result = [];',
  ' else if (channel === "session.list") result = [interactive, mirror];',
  ' else if (channel === "logs.query") result = [];',
  ' else if (channel === "update.check") result = {available:true,current:"1.0.0",latest:"1.1.0",notes:"Melhorias de interface e estabilidade."};',
  ' else if (channel === "device.stream") {',
  '   result = { ok:true };',
  '   if (payload.action === "start") {',
  '     const sessionId = payload.sessionId;',
  '     setTimeout(() => {',
  '       process.parentPort.postMessage({event:"device.screen",payload:{sessionId,kind:"meta",width:360,height:720,interactive:true}});',
  '       process.parentPort.postMessage({event:"device.screen",payload:{sessionId,kind:"jpeg",data:new Uint8Array(readFileSync(process.env.MR_UI_DEMO_PNG))}});',
  '     }, 350);',
  '   }',
  ' } else throw new Error("COMMAND_INVALID");',
  ' process.parentPort.postMessage({ id, ok:true, result });',
  ' } catch(error) { process.parentPort.postMessage({ id,ok:false,error:{code:error.message} }); }',
  '});',
].join('\n');
const corePath = path.join(work,'core.mjs');
const pngPath = path.join(work,'mock-screen.png');
await writeFile(corePath,fakeCore);
let vite;
let app;
try {
  vite = await createServer({configFile:path.join(repo,'vite.config.mjs'),server:{port:0}});
  await vite.listen();
  app = await electron.launch({args:[repo],cwd:repo,env:{
    ...process.env,MR_CORE_ENTRY:corePath,MR_DATA_DIR:work,
    MR_UI_DEMO_PNG:pngPath,VITE_DEV_SERVER_URL:vite.resolvedUrls.local[0],
  }});
  const page = await app.firstWindow();
  page.on('pageerror',error=>console.error('PAGEERROR:',error.message));
  await page.waitForFunction(()=>Boolean(window.runner?.invoke));
  await page.setViewportSize({width:1280,height:900});
  // biome-ignore lint/performance/useDomNodeTextContent: texto visível, como o usuário lê (innerText do Playwright)
  console.log('BOOT',JSON.stringify({url:page.url(),body:(await page.locator('body').innerText()).slice(0,1400)}));
  const png = await page.evaluate(()=>{
    const c = document.createElement('canvas'); c.width=360; c.height=720;
    const g=c.getContext('2d'); g.fillStyle='#19283a';g.fillRect(0,0,360,720);
    g.fillStyle='#65ddc5';g.fillRect(0,0,360,48);
    g.fillStyle='#f3f7ff';g.font='bold 25px Arial';g.fillText('Prévia simulada',24,105);
    g.font='17px Arial';g.fillText('Painel de aparelho',24,143);
    g.fillStyle='#2d405b';g.fillRect(24,192,312,94);
    g.fillStyle='#f3f7ff';g.fillText('Renderização de teste',36,241);
    return c.toDataURL('image/png').split(',')[1];
  });
  await writeFile(pngPath,Buffer.from(png,'base64'));
  for (const theme of ['dark','light']) {
    await page.getByRole('group',{name:'Tema'}).getByRole('button',{name:theme==='dark'?'Tema escuro':'Tema claro'}).click();
    await page.waitForFunction(t=>document.documentElement.dataset.theme===t,theme);
    await page.getByRole('navigation',{name:'Navegação principal'}).getByRole('button',{name:'Nova sessão'}).click();
    await page.getByRole('heading',{name:'Nova sessão',level:1}).first().waitFor();
    const banner=page.getByRole('status').filter({hasText:'Nova versão'});
    await banner.waitFor({timeout:10000});
    await page.screenshot({path:path.join(output,'banner-'+theme+'.png'),fullPage:true,animations:'disabled'});
    await page.getByRole('navigation',{name:'Navegação principal'}).getByRole('button',{name: 'Sessões', exact: true}).click();
    await page.getByTestId('session-card').first().waitFor();
    await page.getByTestId('device-screen').waitFor({timeout:10000});
    await page.waitForTimeout(850);
    const device = await page.evaluate(()=>{
      const c=document.querySelector('[data-testid="device-screen"]');
      return {width:c?.width,height:c?.height,overflow:document.querySelector('main').scrollWidth-document.querySelector('main').clientWidth};
    });
    if (device.width<100 || device.height<100) throw new Error('SCREEN_NOT_RENDERED '+JSON.stringify(device));
    await page.screenshot({path:path.join(output,'device-'+theme+'.png'),fullPage:true,animations:'disabled'});
    const mirrorCard=page.getByTestId('session-card').filter({hasText:'mirror.device'});
    await mirrorCard.locator('.session-select').click();
    const mirror = page.getByTestId('device-screen');
    await mirror.waitFor({state:'attached',timeout:10000});
    await page.screenshot({path:path.join(output,'mirror-'+theme+'.png'),fullPage:true,animations:'disabled'});
    console.log(JSON.stringify({theme,banner:'visible',device,mirror:'overlay rendered',screenshots:['banner','device','mirror'].map(n=>path.join(output,n+'-'+theme+'.png'))}));
    await page.getByTestId('session-card').filter({hasText:'interactive.device'}).locator('.session-select').click();
  }
} finally {
  await app?.close();
  await vite?.close();
  await rm(work,{recursive:true,force:true});
}
