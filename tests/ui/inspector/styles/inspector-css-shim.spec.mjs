import { test, expect, _electron as electron } from '@playwright/test';
import path from 'node:path';
import { agentCss } from '../../../../src/contexts/observation/infrastructure/inspector/elements/agent-css.mjs';

// The shim runs over chobitsu's CSS domain; here chobitsu is a stub that answers what the shim asks of it, in a real Chromium page with a real CSSOM.
const STUB = `
  window.__registered = null; window.__sheetTexts = {};
  window.chobitsu = {
    domain: name => name === 'DOM' ? { getNode: () => ({ node: document.getElementById('alvo') }) }
      : { getMatchedStylesForNode: () => ({ matchedCSSRules: [] }), getStyleSheetText: async ({ styleSheetId }) => { await new Promise(resolve => setTimeout(resolve, window.__delay || 0)); return { text: window.__sheetTexts[styleSheetId] }; }, setStyleTexts: () => { throw new Error('native edit'); } },
    register: (name, impl) => { window.__registered = impl; }, onMessage: () => {},
  };
  window.__tag = () => { for (let at = 0; at < document.styleSheets.length; at++) document.styleSheets[at].styleSheetId ??= 'sheet-' + Math.random().toString(36).slice(2); };
  window.__ask = method => { window.__tag(); return window.__registered[method]({ nodeId: 1 }); };
  window.__edit = edits => { window.__tag(); return window.__registered.setStyleTexts({ edits }); };
`;

async function open(page, body, texts = {}) {
  await page.route('http://shim.test/**', route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: `<!doctype html><meta charset="utf-8">${body}` });
    if (texts[url.pathname]) return route.fulfill({ contentType: 'text/css', body: texts[url.pathname] });
    return route.fulfill({ status: 404, body: '' });
  });
  await page.goto('http://shim.test/');
  await page.evaluate(STUB);
  await page.evaluate(agentCss);
}
const rulesOf = page => page.evaluate(async () => (await window.__ask('getMatchedStylesForNode')).matchedCSSRules.map(item => ({ selector: item.rule.selectorList.text, text: item.rule.style.cssText,
  properties: item.rule.style.cssProperties.map(property => ({ name: property.name, value: property.value, important: property.important, range: property.range })), media: item.rule.media?.length ?? 0 })));
const color = page => page.evaluate(() => getComputedStyle(document.getElementById('alvo')).color);

const apps = [];
test.afterEach(async () => { while (apps.length) await apps.pop().close(); });
const newPage = async () => {
  const app = await electron.launch({ args: [path.resolve('tests/ui/support/windows/blank-window-main.cjs')] });
  apps.push(app);
  return app.firstWindow();
};

test('a página muda a regra em tempo de execução: o painel mostra o valor de agora e a edição de outra propriedade preserva a mudança', async () => {
  const page = await newPage();
  await open(page, '<style>#alvo{color:red;font-size:20px}</style><div id="alvo">x</div>');
  const before = await rulesOf(page);
  expect(before[0].properties.map(property => property.value)).toEqual(['red', '20px']);
  await page.evaluate(() => { document.styleSheets[0].cssRules[0].style.setProperty('color', 'blue'); });
  const now = await rulesOf(page);
  expect(now[0].properties[0]).toMatchObject({ name: 'color', value: 'blue' });
  const size = now[0].properties[1];
  await page.evaluate(edit => window.__edit([edit]), { styleSheetId: await page.evaluate(() => document.styleSheets[0].styleSheetId), range: size.range, text: 'font-size:30px;' });
  expect(await color(page)).toBe('rgb(0, 0, 255)');
  expect(await page.evaluate(() => getComputedStyle(document.getElementById('alvo')).fontSize)).toBe('30px');
});

test('uma edição desenhada sobre o texto que a página já mudou é recusada e não grava texto velho por cima', async () => {
  const page = await newPage();
  await open(page, '<style>#alvo{color:red;font-size:20px}</style><div id="alvo">x</div>');
  const shown = (await rulesOf(page))[0].properties[1];
  await page.evaluate(() => { document.styleSheets[0].cssRules[0].style.setProperty('color', 'blue'); });
  const outcome = await page.evaluate(async edit => window.__edit([edit]).then(() => 'applied', error => String(error.message)), { styleSheetId: await page.evaluate(() => document.styleSheets[0].styleSheetId), range: shown.range, text: 'font-size:30px;' });
  expect(outcome).toMatch(/changed/);
  expect(await color(page)).toBe('rgb(0, 0, 255)');
  expect(await page.evaluate(() => getComputedStyle(document.getElementById('alvo')).fontSize)).toBe('20px');
});

test('o arquivo vale enquanto cada regra bate com a página: linhas do arquivo; depois que o <style> muda, o painel lê o texto novo', async () => {
  const page = await newPage();
  await open(page, '<style>\n\n#alvo { COLOR: red ;\n  font-size: 20px }\n</style><div id="alvo">x</div>');
  const first = (await rulesOf(page))[0];
  expect(first.properties[0].range.startLine).toBe(2);
  expect(first.properties[1].range.startLine).toBe(3);
  await page.evaluate(() => { document.querySelector('style').textContent = '#alvo{color:green}'; });
  const second = await rulesOf(page);
  expect(second[0].properties.map(property => property.value)).toEqual(['green']);
});

test('!important colado, com espaço depois do ! ou em maiúsculas é reconhecido, e o valor vem sem ele', async () => {
  const page = await newPage();
  await open(page, '<style>#alvo{color:red!important;margin:1px ! important;padding:2px !IMPORTANT;font-size:3px}</style><div id="alvo">x</div>');
  const [rule] = await rulesOf(page);
  expect(rule.properties.map(property => [property.name, property.value, property.important])).toEqual([['color', 'red', true], ['margin', '1px', true], ['padding', '2px', true], ['font-size', '3px', false]]);
});

test('@container só conta com o container medido e @layer vale sem condição; consulta que não dá para medir não é dada como ativa', async () => {
  const page = await newPage();
  await open(page, `<style>
    #host{container-type:inline-size;width:600px}
    @container (min-width: 500px){#alvo{color:red}}
    @container (min-width: 700px){#alvo{letter-spacing:9px}}
    @container (width > 100px){#alvo{word-spacing:5px}}
    @layer base{#alvo{font-size:11px}}
  </style><div id="host"><div id="alvo">x</div></div>`);
  const rules = await rulesOf(page);
  expect(rules.map(rule => rule.text)).toEqual(['color:red', 'font-size:11px']);
});

test('duas edições antes de o texto do <link> carregar: as duas valem, uma depois da outra', async () => {
  const page = await newPage();
  const file = '#alvo{color:red;font-size:20px}\n';
  await open(page, '<link rel="stylesheet" href="/site.css"><div id="alvo">x</div>', { '/site.css': file });
  await page.evaluate(text => { window.__delay = 300; window.__tag(); window.__sheetTexts[document.styleSheets[0].styleSheetId] = text; }, file);
  const id = await page.evaluate(() => document.styleSheets[0].styleSheetId);
  const done = await page.evaluate(async sheet => {
    const one = window.__edit([{ styleSheetId: sheet, range: { startLine: 0, startColumn: 6, endLine: 0, endColumn: 16 }, text: 'color:tan;' }]);
    const two = window.__edit([{ styleSheetId: sheet, range: { startLine: 0, startColumn: 16, endLine: 0, endColumn: 30 }, text: 'font-size:30px;' }]);
    await Promise.all([one, two]);
    const style = getComputedStyle(document.getElementById('alvo'));
    return { color: style.color, size: style.fontSize };
  }, id);
  expect(done).toEqual({ color: 'rgb(210, 180, 140)', size: '30px' });
});
