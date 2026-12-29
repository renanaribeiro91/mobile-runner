import { test, expect, _electron as electron } from '@playwright/test';
import http from 'node:http';
import { createPageHand } from '../../../../src/contexts/devices/infrastructure/web/hand/page-hand.mjs';

const page = `<!doctype html><html><head><meta name="viewport" content="width=device-width"></head><body style="margin:0;height:100vh;overflow:hidden">
<script>window.events = []; window.log = id => events.push(id);
customElements.define('x-page', class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML = '<style>.inner{position:absolute;inset:200px 0 0 0;overflow-y:auto}</style><div class="inner"><slot></slot></div>'; } });
customElements.define('x-button', class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML = '<button style="width:200px;height:40px"><slot></slot></button>'; } });</script>
<x-button style="position:absolute;left:0;top:0" onclick="log('entrar')">Entrar</x-button>
<form style="position:absolute;left:0;top:60px;margin:0" onsubmit="event.preventDefault(); log('enviado ' + this.nome.value)"><input name="nome" style="width:200px;height:40px"><button>Enviar</button></form>
<label style="position:absolute;left:0;top:120px;height:40px"><input type="checkbox" id="aceito">Aceito</label>
<x-page><div style="height:3000px"><button style="width:200px;height:60px" onclick="log('lista')">Lista</button></div></x-page>
</body></html>`;

let app, server, address;
test.beforeAll(async () => {
  server = http.createServer((_, response) => { response.setHeader('content-type', 'text/html; charset=utf-8'); response.end(page); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  address = `http://127.0.0.1:${server.address().port}/`;
  app = await electron.launch({ args: ['tests/ui/support/windows/blank-window-main.cjs'] });
});
test.afterAll(async () => { await app?.close(); await new Promise(resolve => server?.close(resolve)); });

/** The page seen as a phone shows it: three pixels for each one of the page, below a status bar of `bar` pixels of the page. */
async function open(bar = 0) {
  const tab = await app.firstWindow();
  await tab.goto(address);
  const cdp = await tab.context().newCDPSession(tab), sent = [];
  const { width, height } = await tab.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  const hand = createPageHand({ command: (method, params) => { sent.push(params.expression.length); return cdp.send(method, params); }, sizeOf: () => ({ width: width * 3, height: (height + bar) * 3 }) });
  const at = (x, y) => ({ x: x * 3, y: (y + bar) * 3 });
  return { tab, hand, at, sent, close: () => cdp.detach(), events: () => tab.evaluate(() => events) };
}

test('o clique da pessoa na imagem do iPhone chega ao botão, ao campo e à caixinha da página, sem nada aberto no aparelho', async () => {
  const { tab, hand, at, sent, events, close } = await open(20);
  await hand.act('tap', { at: at(30, 20) });
  expect(await events()).toEqual(['entrar']);
  await expect(hand.act('type', { text: 'a' })).rejects.toMatchObject({ code: 'OPERATION_UNSUPPORTED' });
  await hand.act('tap', { at: at(30, 80) });
  await hand.act('type', { text: 'Joana é' });
  await hand.act('press', { key: 'delete' });
  await hand.act('press', { key: 'enter' });
  expect(await events()).toEqual(['entrar', 'enviado Joana ']);
  await hand.act('tap', { at: at(8, 140) });
  expect(await tab.evaluate(() => document.getElementById('aceito').checked)).toBe(true);
  expect(sent.filter(size => size > 500)).toHaveLength(1);
  await close();
});

test('o dedo arrasta a lista enquanto anda, ela continua ao soltar, e o arrasto não vira clique', async () => {
  const { tab, hand, at, events, close } = await open();
  const top = () => tab.evaluate(() => document.querySelector('x-page').shadowRoot.querySelector('.inner').scrollTop);
  const start = at(60, 240);
  await hand.touch('down', start.x, start.y);
  for (let step = 1; step <= 6; step++) { const point = at(60, 240 - step * 20); await hand.touch('move', point.x, point.y); await tab.waitForTimeout(16); }
  const held = await top();
  expect(held).toBeGreaterThan(80);
  const end = at(60, 120);
  await hand.touch('up', end.x, end.y);
  await expect.poll(top).toBeGreaterThan(held + 5);
  expect(await events()).toEqual([]);
  await close();
});

test('a página recarregada recebe o toque de novo, e um botão que só o iPhone tem é recusado com a saída', async () => {
  const { tab, hand, at, events, close } = await open();
  await hand.act('tap', { at: at(30, 20) });
  await tab.reload();
  await hand.act('tap', { at: at(30, 20) });
  expect(await events()).toEqual(['entrar']);
  await expect(hand.act('press', { key: 'home' })).rejects.toMatchObject({ code: 'OPERATION_UNSUPPORTED', details: { reason: 'Aperte esse botão no próprio iPhone' } });
  await close();
});
