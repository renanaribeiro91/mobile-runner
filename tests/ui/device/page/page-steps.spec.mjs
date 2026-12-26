import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { stepsScript } from '../../../../src/contexts/observation/infrastructure/capture/page/steps/page-steps.mjs';

/** Components built as Ionic builds them: the button that gets the tap lives inside, and the words stay outside. */
const html = `<!doctype html><script>
for (const [tag, inside] of [['ion-button', '<button><span><slot></slot></span></button>'], ['ion-item', '<button><slot></slot></button>'], ['x-shell', '<main><button>Dentro</button><button id="vazio" style="width:40px;height:20px"></button><slot></slot></main>']])
  customElements.define(tag, class extends HTMLElement { connectedCallback() { this.attachShadow({ mode: 'open' }).innerHTML = inside; } });
</script>
<ion-button>Entrar</ion-button><ion-item>Pedido 01</ion-item><ion-button id="icone"><ion-icon name="cart" aria-label="Carrinho" style="display:inline-block;width:20px;height:20px"></ion-icon></ion-button>
<button aria-label="Fechar">x</button><x-shell>texto da tela inteira</x-shell>
<div role="button">7</div><button>1 ou 5</button><button aria-label="três">3</button><button>2 itens</button><div id="livre" contenteditable style="width:80px;height:20px">conversa</div>
<label for="senha">Senha</label><input id="senha" type="password"><label><input id="termos" type="checkbox"> Aceito os termos</label>`;

test('cada toque leva o nome que a tela mostra, também em componentes com o botão por dentro; o que se digita nunca sai da página', async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-page-steps-')));
  await writeFile(path.join(root, 'main.cjs'), `const { app, BrowserWindow } = require('electron'); app.dock?.hide(); app.whenReady().then(() => new BrowserWindow({ show: false, width: 800, height: 600 }).loadFile('page.html'));`);
  await writeFile(path.join(root, 'page.html'), `${html}<script>window.steps = []; ${stepsScript('window.steps.push(step)')}</script>`);
  const app = await electron.launch({ args: [path.join(root, 'main.cjs')] });
  try {
    const page = await app.firstWindow();
    await page.locator('ion-button').first().click();
    await page.locator('ion-item').click();
    await page.locator('#icone').click();
    await page.getByRole('button', { name: 'Fechar' }).click();
    await page.getByRole('button', { name: 'Dentro' }).click();
    await page.locator('#vazio').click();
    for (const name of ['7', '1 ou 5', 'três', '2 itens']) await page.getByRole('button', { name, exact: true }).click();
    await page.locator('#livre').click();
    await page.locator('#senha').fill('segredo987');
    await page.locator('#termos').click();
    const steps = await page.evaluate(() => window.steps);
    expect(steps.filter(step => step.action === 'tap').map(step => step.name)).toEqual(['Entrar', 'Pedido 01', 'Carrinho', 'Fechar', 'Dentro', '', '2 itens']);
    expect(steps.filter(step => step.action === 'keys')).toEqual(Array(3).fill({ action: 'keys', kind: 'step' }));
    expect(steps.filter(step => !['tap', 'keys'].includes(step.action)).map(step => [step.action, step.name])).toEqual([['fill', 'Senha'], ['check', 'Aceito os termos']]);
    expect(JSON.stringify(steps)).not.toMatch(/segredo987|conversa|1 ou 5/);
  } finally { await app.close(); await rm(root, { recursive: true, force: true }); }
});
