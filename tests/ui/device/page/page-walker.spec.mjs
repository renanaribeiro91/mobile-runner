import { test, expect, _electron as electron } from '@playwright/test';
import http from 'node:http';
import path from 'node:path';
import { createDeviceControl } from '../../../../src/contexts/devices/application/session/control/device-control.mjs';
import { createCdpPage } from '../../../../src/contexts/devices/infrastructure/web/page/cdp-page.mjs';
import { flatten } from '../../../../src/contexts/devices/domain/screen/tree/nodes/nodes.mjs';
import { walkerSource } from '../../../../src/contexts/devices/infrastructure/web/walker/page-walker.mjs';

const items = Array.from({ length: 40 }, (_, index) => `<li><button onclick="log('item-${index + 1}')">Item ${index + 1}</button></li>`).join('');
const page = `<!doctype html><html><body style="margin:0;height:3200px">
<script>
  window.events = [];
  window.log = (id, event) => window.events.push({ id, trusted: event ? event.isTrusted : null });
  customElements.define('x-card', class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML =
    '<button id="go">Entrar</button><input aria-label="CPF"><slot></slot>'; this.shadowRoot.getElementById('go').onclick = event => log('entrar', event); } });
  customElements.define('x-sealed', class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: 'closed' }).innerHTML = '<button>Escondido</button>'; } });
  // The two shapes of an Ionic page: a button whose label is slotted text, and a field without a shadow root whose framework hides the children it drew.
  customElements.define('x-button', class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML =
    '<style>button{width:200px;height:40px;position:relative}</style><button><span><slot></slot></span></button>'; } });
  customElements.define('x-input', class extends HTMLElement { connectedCallback() { this.innerHTML = '<label><span>Usuário</span><input aria-label="Usuário"></label>';
    Object.defineProperty(this, 'childNodes', { get: () => [] }); Object.defineProperty(this, 'firstChild', { get: () => null }); Object.defineProperty(this, 'children', { get: () => [] }); } });
  // An Ionic list: the button is see-through and clipped, and what is over it is the drawing in the same label.
  customElements.define('x-select', class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML =
    '<style>label{display:block;width:240px;height:48px;position:relative}.inner{position:absolute;inset:0;z-index:2}button{position:absolute;inset:0;opacity:0;clip:rect(0 0 0 0)}</style><label><div class="inner"><span>Selecione</span><button aria-label="Tipo de documento"></button></div></label>';
    this.shadowRoot.querySelector('button').onclick = event => log('lista', event); } });
</script>
<x-input></x-input><x-button onclick="log('continuar', event)">Continuar</x-button>
<h1>Consulta</h1>
<x-card>Texto cru<span>Texto no slot</span></x-card>
<x-sealed style="display:block;height:30px"></x-sealed>
<iframe style="width:300px;height:80px" srcdoc="<input aria-label='Nome'><button onclick=&quot;parent.log('enviar', event)&quot;>Enviar</button>"></iframe>
<iframe style="width:300px;height:60px" src="__OTHER__"></iframe>
<input type="password" aria-label="Senha" value="segredo123">
<input aria-label="Busca" value="antes">
<ul>${items}</ul>
<div style="position:absolute;top:3000px"><p>Rodapé</p></div>
</body></html>`;

const smooth = `<!doctype html><html style="scroll-behavior:smooth"><body style="margin:0;height:6000px">
<script>window.events = []; window.log = id => window.events.push(id);</script>
<button style="position:absolute;top:4800px;left:40px;width:200px;height:60px" onclick="log('longe')">Longe</button></body></html>`;

let app; let server; let outer; let other;
test.beforeAll(async () => {
  server = http.createServer((request, response) => { response.setHeader('content-type', 'text/html; charset=utf-8'); response.end(request.url === '/other' ? '<p>de fora</p>' : request.url === '/smooth' ? smooth : page.replace('__OTHER__', other)); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  outer = `http://127.0.0.1:${port}/`;
  other = `http://localhost:${port}/other`;
  app = await electron.launch({ args: ['tests/ui/support/windows/blank-window-main.cjs'] });
});
test.afterAll(async () => { await app?.close(); await new Promise(resolve => server?.close(resolve)); });

async function open() {
  const tab = await app.firstWindow();
  await tab.goto(outer);
  const cdp = await tab.context().newCDPSession(tab);
  const control = createDeviceControl({ web: createCdpPage({ command: (method, params) => cdp.send(method, params) }), platform: 'web' });
  return { tab, control, context: { close: () => cdp.detach() } };
}
const find = (nodes, role, name) => flatten(nodes).find(node => node.role === role && node.name === name);

test('página Ionic: o botão com rótulo no slot recebe o toque e o campo que esconde os filhos é lido e preenchido', async () => {
  const { control, tab, context } = await open();
  try {
    const seen = await control.observe({ format: 'json', scope: 'all', maxNodes: 1000 });
    expect(find(seen.nodes, 'textbox', 'Usuário')).toBeTruthy();
    expect(await control.send('type', { target: 'Usuário', text: 'ana' })).toMatchObject({ ok: true });
    expect(await tab.evaluate(() => document.querySelector('x-input input').value)).toBe('ana');
    const tapped = await control.send('tap', { ref: find(seen.nodes, 'button', 'Continuar').ref });
    expect(tapped.ok).toBe(true);
    expect(await tab.evaluate(() => window.events)).toEqual([{ id: 'continuar', trusted: true }]);
    // What really covers it still refuses the tap.
    await tab.evaluate(() => { const veil = document.createElement('div'); veil.style.cssText = 'position:fixed;inset:0;z-index:9'; document.body.append(veil); });
    await expect(control.send('tap', { target: 'Continuar' })).rejects.toMatchObject({ code: 'ELEMENT_NOT_ACTIONABLE' });
  } finally { await context.close(); }
});

test('o leitor atravessa shadow root aberto, slot e iframe da mesma origem, e marca o que não alcança', async () => {
  const { control, tab, context } = await open();
  try {
    const seen = await control.observe({ format: 'json', scope: 'all', maxNodes: 1000 });
    const view = await tab.evaluate(() => ({ w: innerWidth, dpr: devicePixelRatio }));
    expect(seen.screen).toMatchObject({ w: Math.round(view.w * view.dpr), scale: view.dpr });
    expect(find(seen.nodes, 'button', 'Entrar')?.source).toBe('web');
    expect(find(seen.nodes, 'textbox', 'CPF')).toBeTruthy();
    expect(find(seen.nodes, 'text', 'Texto no slot')).toBeTruthy();
    expect(find(seen.nodes, 'text', 'Texto cru')).toBeTruthy();
    const inside = find(seen.nodes, 'textbox', 'Nome');
    expect(inside.rect.y).toBeGreaterThan(0);
    expect(find(seen.nodes, 'button', 'Enviar')).toBeTruthy();
    expect(flatten(seen.nodes).some(node => node.role === 'frame' && node.opaque === 'iframe de outra origem')).toBe(true);
    expect(flatten(seen.nodes).some(node => node.opaque === 'sombra fechada')).toBe(true);
    expect(find(seen.nodes, 'button', 'Escondido')).toBeFalsy();
    const secret = find(seen.nodes, 'textbox', 'Senha');
    expect(secret.state.secure).toBe(true);
    expect(JSON.stringify(seen)).not.toContain('segredo123');
    expect(find(seen.nodes, 'textbox', 'Busca').value).toBe('antes');
  } finally { await context.close(); }
});

test('o rótulo em volta do campo dá só o nome dele, sem as opções nem o que está escrito dentro', async () => {
  const { control, tab, context } = await open();
  try {
    await tab.evaluate(() => { const form = document.createElement('form'); form.innerHTML = '<label>Estado<select><option>Escolha</option><option>Bahia</option></select></label><label>Recado<textarea>Olá</textarea></label><label><select title="País"><option>Brasil</option></select></label>'; document.body.prepend(form); });
    const seen = await control.observe({ format: 'json', scope: 'all', maxNodes: 1000 });
    expect(find(seen.nodes, 'combobox', 'Estado')).toBeTruthy();
    expect(find(seen.nodes, 'textbox', 'Recado')).toBeTruthy();
    expect(find(seen.nodes, 'combobox', 'País')).toBeTruthy();
  } finally { await context.close(); }
});

test('lista longa vira resumo e o texto compacto cita ref, papel, nome, retângulo e origem', async () => {
  const { control, context } = await open();
  try {
    const seen = await control.observe({ scope: 'all' });
    expect(seen.text).toMatch(/^obs 1 · web · \d+x\d+ · \d+ nós · omitidos 22/);
    expect(seen.text).toContain('… +22 itens parecidos (use scroll ou root)');
    expect(seen.text).toMatch(/\[e\d+\] button "Entrar" \d+,\d+ \d+x\d+ web/);
    expect(seen.text).not.toContain('segredo123');
  } finally { await context.close(); }
});

test('agir por ref gera eventos confiáveis: toque no shadow DOM, digitação no iframe, limpar e rolar até o texto', async () => {
  const { control, tab, context } = await open();
  try {
    const seen = await control.observe({ format: 'json' });
    const entrar = find(seen.nodes, 'button', 'Entrar');
    const tapped = await control.send('tap', { ref: entrar.ref });
    expect(tapped).toMatchObject({ ok: true, resumo: 'Tocou em "Entrar"' });
    expect(await tab.evaluate(() => window.events)).toEqual([{ id: 'entrar', trusted: true }]);

    const nome = find(seen.nodes, 'textbox', 'Nome');
    await control.send('type', { ref: nome.ref, text: 'Ação é ótima' });
    const frame = tab.frames().find(item => item !== tab.mainFrame() && item.url() === 'about:srcdoc');
    expect(await frame.evaluate(() => document.querySelector('input').value)).toBe('Ação é ótima');
    await control.send('tap', { ref: find(seen.nodes, 'button', 'Enviar').ref });
    expect((await tab.evaluate(() => window.events)).at(-1)).toEqual({ id: 'enviar', trusted: true });
    await control.send('clear', { ref: nome.ref });
    expect(await frame.evaluate(() => document.querySelector('input').value)).toBe('');

    const busca = find(seen.nodes, 'textbox', 'Busca');
    await control.send('clear', { ref: busca.ref });
    await control.send('type', { ref: busca.ref, text: 'depois' });
    expect(await tab.evaluate(() => document.querySelector('input[aria-label=Busca]').value)).toBe('depois');

    const found = await control.send('scroll', { direction: 'down', amount: 0.9, until: { text: 'Rodapé' }, maxScrolls: 20 });
    expect(found.motivo).toBe('ACHADO');
    expect(await tab.evaluate(() => window.scrollY)).toBeGreaterThan(1000);

    const after = await control.observe({ format: 'json' });
    expect(find(after.nodes, 'button', 'Entrar')).toBeFalsy();
    await expect(control.send('tap', { ref: entrar.ref })).resolves.toMatchObject({ ok: false, ask: 'NOT_FOUND' });
    
  } finally { await context.close(); }
});

test('lista do Ionic: o desenho dela por cima do botão é ela mesma, e o toque a abre; outro botão no mesmo rótulo não passa por ela', async () => {
  const { control, tab, context } = await open();
  try {
    await tab.evaluate(() => document.body.prepend(document.createElement('x-select')));
    expect(await control.send('tap', { target: 'Tipo de documento' })).toMatchObject({ ok: true });
    expect((await tab.evaluate(() => window.events)).map(event => event.id)).toEqual(['lista']);
    await tab.evaluate(() => { const other = document.createElement('button'); other.style.cssText = 'opacity:1;clip:auto;z-index:3'; other.textContent = 'Apagar'; document.querySelector('x-select').shadowRoot.querySelector('.inner').append(other); });
    await expect(control.send('tap', { target: 'Tipo de documento' })).rejects.toMatchObject({ code: 'ELEMENT_NOT_ACTIONABLE' });
  } finally { await context.close(); }
});

test('botão que se ativa logo depois de o campo ser preenchido recebe o toque; o que segue desativado é recusado', async () => {
  const { control, tab, context } = await open();
  try {
    await tab.evaluate(() => { const go = document.querySelector('x-card').shadowRoot.getElementById('go'); go.disabled = true; setTimeout(() => { go.disabled = false; }, 400); });
    expect(await control.send('tap', { target: 'Entrar' })).toMatchObject({ ok: true });
    expect((await tab.evaluate(() => window.events)).map(event => event.id)).toEqual(['entrar']);
    await tab.evaluate(() => { document.querySelector('x-card').shadowRoot.getElementById('go').disabled = true; });
    await expect(control.send('tap', { target: 'Entrar' })).rejects.toMatchObject({ code: 'ELEMENT_NOT_ACTIONABLE', details: { reason: 'o elemento está desativado' } });
  } finally { await context.close(); }
});

test('elemento coberto não recebe o toque e a recusa diz isso', async () => {
  const { control, tab, context } = await open();
  try {
    const seen = await control.observe({ format: 'json' });
    const entrar = find(seen.nodes, 'button', 'Entrar');
    await tab.evaluate(() => { const veil = document.createElement('div'); veil.style.cssText = 'position:fixed;inset:0;background:#0003'; document.body.append(veil); });
    await expect(control.send('tap', { ref: entrar.ref })).rejects.toMatchObject({ code: 'ELEMENT_NOT_ACTIONABLE', details: { reason: 'outro elemento está por cima dele' } });
    expect(await tab.evaluate(() => window.events)).toEqual([]);
  } finally { await context.close(); }
});

test('pelo tratador do main e o depurador da janela: mesmo leitor, ação confiável e método fora da lista recusado', async () => {
  const SESSION = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const file = path.resolve('electron/web-sessions/control/web-control.mjs');
  const tab = await app.firstWindow();
  await tab.goto(outer);
  await app.evaluate(({ BrowserWindow }) => { const { debugger: inspector } = BrowserWindow.getAllWindows()[0].webContents; if (!inspector.isAttached()) inspector.attach('1.3'); });
  const command = (method, params) => app.evaluate(({ BrowserWindow }, { file, session, method, params }) => {
    const { handleWebCommand } = process.mainModule.require(file);
    const contents = BrowserWindow.getAllWindows()[0].webContents;
    return new Promise(resolve => handleWebCommand({ id: 'x', channel: 'web.command', payload: { sessionId: session, method, params } }, { open: () => ({ webContents: contents }), core: { postMessage: resolve } }));
  }, { file, session: SESSION, method, params }).then(answer => { if (!answer.ok) throw Object.assign(new Error(answer.error.message ?? answer.error.code), { code: answer.error.code }); return answer.value; });
  try {
    const control = createDeviceControl({ web: createCdpPage({ command }), platform: 'web' });
    const seen = await control.observe({ format: 'json' });
    const entrar = find(seen.nodes, 'button', 'Entrar');
    expect(entrar).toBeTruthy();
    await control.send('tap', { ref: entrar.ref });
    expect(await tab.evaluate(() => window.events)).toEqual([{ id: 'entrar', trusted: true }]);
    await expect(command('Browser.close')).rejects.toMatchObject({ code: 'WEB_COMMAND_DENIED' });
    expect(await tab.evaluate(() => 1)).toBe(1);
  } finally { await app.evaluate(({ BrowserWindow }) => { const { debugger: inspector } = BrowserWindow.getAllWindows()[0].webContents; if (inspector.isAttached()) inspector.detach(); }); }
});

test('com scroll-behavior suave na página, o leitor devolve o retângulo final e o toque acerta o elemento', async () => {
  const tab = await app.firstWindow();
  await tab.goto(`${outer}smooth`);
  const cdp = await tab.context().newCDPSession(tab);
  try {
    const control = createDeviceControl({ web: createCdpPage({ command: (method, params) => cdp.send(method, params) }), platform: 'web' });
    const seen = await control.observe({ format: 'json', scope: 'all' });
    const far = find(seen.nodes, 'button', 'Longe');
    const prepared = await tab.evaluate(async source => {
      const walk = new Function(`return (${source})`)();
      const key = walk({ op: 'observe', scope: 'all' }).nodes.flatMap(function all(node) { return [node, ...node.children.flatMap(all)]; }).find(node => node.name === 'Longe').key;
      return walk({ op: 'prepare', key });
    }, walkerSource);
    const final = await tab.evaluate(() => { const box = document.querySelector('button').getBoundingClientRect(); return { x: box.left, y: box.top, w: box.width, h: box.height }; });
    expect(prepared.rect).toEqual(final);
    expect(await tab.evaluate(() => window.scrollY)).toBeGreaterThan(4000);
    await tab.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await control.send('tap', { ref: far.ref });
    expect(await tab.evaluate(() => window.events)).toEqual(['longe']);
  } finally { await cdp.detach(); }
});

test('com a página ampliada, o lugar lido é o da tela: um toque nele e um toque pelo nome acertam o botão', async () => {
  const { control, tab, context } = await open();
  const cdp = await tab.context().newCDPSession(tab);
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setVisualZoomLevelLimits(1, 3));
    await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1.5 });
    await expect.poll(() => tab.evaluate(() => window.visualViewport.scale)).toBe(1.5);
    const { rect } = find((await control.observe({ format: 'json' })).nodes, 'button', 'Entrar');
    const dpr = await tab.evaluate(() => devicePixelRatio);
    await app.evaluate(({ BrowserWindow }, at) => { for (const type of ['mouseDown', 'mouseUp']) BrowserWindow.getAllWindows()[0].webContents.sendInputEvent({ type, ...at, button: 'left', clickCount: 1 }); },
      { x: Math.round((rect.x + rect.w / 2) / dpr), y: Math.round((rect.y + rect.h / 2) / dpr) });
    await expect.poll(() => tab.evaluate(() => window.events.map(event => event.id)), { timeout: 3000 }).toEqual(['entrar']);
    await control.send('tap', { target: 'Entrar' });
    expect(await tab.evaluate(() => window.events.map(event => event.id))).toEqual(['entrar', 'entrar']);
  } finally { await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 }); await cdp.detach(); await context.close(); }
});

test('o campo em foco da página diz se aceita texto: campo e área de texto sim, botão, desativado e nada em foco não', async () => {
  const tab = await app.firstWindow();
  await tab.goto(outer);
  const cdp = await tab.context().newCDPSession(tab);
  try {
    const page = createCdpPage({ command: (method, params) => cdp.send(method, params) });
    await tab.evaluate(() => document.activeElement?.blur());
    expect(await page.editable()).toBe(false);
    await tab.focus('input[aria-label=Busca]');
    expect(await page.editable()).toBe(true);
    await tab.focus('h1', { timeout: 500 }).catch(() => {});
    await tab.evaluate(() => { document.querySelector('ul button').focus(); });
    expect(await page.editable()).toBe(false);
    await tab.evaluate(() => { const area = document.createElement('textarea'); area.id = 'area'; document.body.append(area); area.focus(); });
    expect(await page.editable()).toBe(true);
    await tab.evaluate(() => { const area = document.getElementById('area'); area.readOnly = true; });
    expect(await page.editable()).toBe(false);
  } finally { await cdp.detach(); }
});

test('a troca de página nunca mistura as duas: antes de a nova aparecer só há a antiga, e durante ou logo depois da animação só a nova', async () => {
  const { control, tab, context } = await open();
  const seen = async () => { const { nodes } = await control.observe({ format: 'json' }); return ['Tela antiga', 'Tela nova'].filter(name => find(nodes, 'button', name)); };
  await tab.evaluate(() => {
    const page = (id, name, extra) => `<div id="${id}" style="position:fixed;inset:0;${extra}"><button>${name}</button></div>`;
    document.body.innerHTML = page('velha', 'Tela antiga', '') + page('nova', 'Tela nova', 'opacity:0');
  });
  expect(await seen()).toEqual(['Tela antiga']);
  await tab.evaluate(() => {
    const next = document.getElementById('nova');
    next.animate([{ opacity: 0.01 }, { opacity: 1 }], { duration: 300 }).onfinish = () => setTimeout(() => { document.getElementById('velha').style.display = 'none'; }, 30);
    next.style.opacity = '1';
  });
  expect(await seen()).toEqual(['Tela nova']);
  await context.close();
});

test('uma animação que nunca acaba não segura a leitura, e um campo pequeno transparente continua sendo lido', async () => {
  const { control, tab, context } = await open();
  await tab.evaluate(() => {
    document.body.innerHTML = '<div id="gira" style="position:fixed;inset:0"><button>Carregando</button><input type="checkbox" aria-label="Aceito" style="opacity:0"></div>';
    document.getElementById('gira').animate([{ opacity: 1 }, { opacity: 0.5 }], { duration: 300, iterations: Infinity });
  });
  const started = Date.now();
  const { nodes } = await control.observe({ format: 'json' });
  expect(Date.now() - started).toBeLessThan(300);
  expect(find(nodes, 'button', 'Carregando')).toBeTruthy();
  expect(find(nodes, 'checkbox', 'Aceito')).toBeTruthy();
  await context.close();
});

test('a página que ficou por baixo de outra inteira não é lida; por baixo de um fundo transparente ou de algo menor, continua', async () => {
  const { control, tab, context } = await open();
  const seen = async over => {
    await tab.evaluate(style => { document.body.innerHTML = `<div style="position:fixed;inset:0;background:#fff"><button>Entrar</button></div><div style="position:fixed;${style}"><button>Início</button></div>`; }, over);
    const { nodes } = await control.observe({ format: 'json' });
    return ['Entrar', 'Início'].filter(name => find(nodes, 'button', name));
  };
  expect(await seen('inset:0;background:#fff')).toEqual(['Início']);
  expect(await seen('inset:0;background:rgba(0,0,0,.5)')).toEqual(['Entrar', 'Início']);
  expect(await seen('inset:0;background:#fff;opacity:.9')).toEqual(['Entrar', 'Início']);
  expect(await seen('inset:60px 0 0;background:#fff')).toEqual(['Entrar', 'Início']);
  await context.close();
});
