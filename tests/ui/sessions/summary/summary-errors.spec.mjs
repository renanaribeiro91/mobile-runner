import { test, expect, _electron as electron } from '@playwright/test';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../../support/page/renderer.mjs';

const long = 'Não foi possível baixar as dependências do projeto: o servidor https://registry.exemplo.invalido/loja/pagamentos/-/pagamentos-checkout-componentes-1.2.3.tgz?token=abcdefghijklmnopqrstuvwxyz0123456789abcdefghijklmnopqrstuvwxyz respondeu com erro e o arquivo /Users/pessoa/Library/Application Support/mobile-runner/cache/npm/_cacache/content-v2/sha512/ab/cd/abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789 ficou incompleto. Tente de novo mais tarde, confira a VPN e o acesso ao registro da empresa antes de repetir.';

const coreSource = `
const repo = id => ({ id, checkoutPath:'/work/'+id, defaultBranch:'main', manifest:{ displayName:id, stages:{dev:{}}, platforms:{web:{}}, variants:[] } });
const long = ${JSON.stringify(long)};
process.parentPort.on('message', ({data: {id, channel, payload}}) => {
  let result;
  if (channel === 'catalog.list') result = [repo('loja')];
  else if (channel === 'session.plan') result = {status:'BLOCKED', planDigest:null, items:[
    {id:'registry', status:'blocked', code:'REGISTRY_UNREACHABLE', message:long, what:'O download das dependências do projeto, que vem do registro npm da empresa.'},
    {id:'config', status:'blocked', code:'CONFIG_INVALID', message:'ERRO_SEM_ESPACOS_'+'x'.repeat(240)},
    {id:'node', status:'warn', code:'NODE_RUNTIME_MISSING', message:'Node 20.11.1 será instalado ao iniciar.'}]};
  else if (channel === 'git.branches') result = {current:{name:'feature/pagamentos-checkout-novo-fluxo-de-confirmacao-com-nome-bem-longo', subject:'ajusta', committedAt:new Date().toISOString(), unpushed:false, dirty:false}, branches:[], tags:[]};
  else if (channel === 'contract.read') result = {repositoryId:payload.repositoryId, file:'.mobile-runner.json', version:{branch:'main', sha:'a'}, folderBranch:'main', editable:true, present:false, contract:null, scripts:[]};
  else return process.parentPort.postMessage({id, ok:false, error:{code:'COMMAND_INVALID'}});
  process.parentPort.postMessage({id, ok:true, result});
});`;

for (const width of [1280, 760, 420]) {
  test(`Resumo com erros longos não estoura o card (${width}px, claro e escuro)`, async () => {
    test.setTimeout(90_000);
    const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-summary-errors-')));
    const entry = path.join(directory, 'core.mjs');
    await writeFile(entry, coreSource);
    const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
    let app;
    try {
      await server.listen();
      app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: directory, MR_CORE_ENTRY: entry, VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
      const page = await app.firstWindow();
      await page.setViewportSize({ width, height: 900 });
      const section = page.getByRole('region', { name: 'Nova sessão' });
      await section.getByLabel('Projeto', { exact: true }).selectOption('loja');
      await section.locator('.start-bar button').click();
      const summary = section.getByRole('complementary', { name: 'Resumo' });
      const side = section.locator('.ns-side');
      await expect(side.locator('.ns-status').getByRole('list', { name: 'Verificações' })).toBeVisible();
      await expect(summary.getByRole('list', { name: 'Verificações' })).toHaveCount(0);
      for (const theme of ['Tema escuro', 'Tema claro']) {
        await page.getByRole('group', { name: 'Tema' }).getByRole('button', { name: theme }).click();
        const overflowing = await side.evaluate(card => {
          const box = card.getBoundingClientRect();
          return [card, ...card.querySelectorAll('*')].filter(node => node.getBoundingClientRect().right > box.right + 1 || node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).overflowX === 'visible' && node.getBoundingClientRect().width > 0 && node.scrollWidth > box.width)
            .map(node => node.tagName + '.' + node.className);
        });
        expect(overflowing).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        if (process.env.MR_SHOTS) {
          await mkdir(process.env.MR_SHOTS, { recursive: true });
          await side.scrollIntoViewIfNeeded();
          await page.screenshot({ path: path.join(process.env.MR_SHOTS, `resumo-erro-${width}-${theme === 'Tema claro' ? 'claro' : 'escuro'}.png`) });
        }
      }
    } finally {
      await app?.close(); await server.close(); await rm(directory, { recursive: true, force: true });
    }
  });
}
