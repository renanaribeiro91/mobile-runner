import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import vm from 'node:vm';
import { pageRendered, probeAppReady } from '../../../../../electron/web-sessions/probe/probe.mjs';

function fixture({ load, evaluate } = {}) {
  let window;
  class BrowserWindow {
    constructor(options) {
      window = this;
      this.options = options;
      const contents = new EventEmitter();
      contents.calls = 0;
      contents.session = { setProxy: async options => { contents.proxyRules = options.proxyRules; } };
      contents.executeJavaScript = async () => { contents.calls += 1; return (await evaluate?.()) ?? { ready: true, seen: '/' }; };
      this.webContents = contents;
    }
    async loadURL(url) { this.url = url; await load?.(this); }
    isDestroyed() { return Boolean(this.destroyed); }
    destroy() { this.destroyed = true; }
  }
  return { BrowserWindow, proxy: async () => ({ port: 4321 }), get window() { return window; } };
}

test('janela oculta e isolada confirma render duas vezes e libera recursos', async () => {
  const f = fixture();
  const result = await probeAppReady({ url: 'http://localhost:4200', timeoutMs: 2000 }, f);
  assert.deepEqual(result, { ready: true, errors: [], warnings: [] });
  assert.equal(f.window.options.show, false);
  assert.equal(f.window.options.webPreferences.partition, 'mr-app-probe');
  assert.equal(f.window.webContents.proxyRules, 'https=http://127.0.0.1:4321');
  assert.equal(f.window.options.webPreferences.backgroundThrottling, false);
  assert.equal(f.window.url, 'http://localhost:4200');
  assert.equal(f.window.webContents.calls, 2);
  assert.equal(f.window.webContents.listenerCount('console-message'), 0);
  assert.equal(f.window.destroyed, true);
});

test('página sem conteúdo visível não é pronta e o timeout informa o último estado', async () => {
  const f = fixture({ evaluate: () => ({ ready: false, seen: '/login root=false elements=0 text=0' }) });
  const result = await probeAppReady({ url: 'http://localhost:4200', timeoutMs: 700 }, f);
  assert.equal(result.ready, false);
  assert.match(result.errors[0], /root=false/);
  assert.equal(f.window.destroyed, true);
});

test('erros de console do app viram avisos sanitizados sem esconder a tela renderizada', async () => {
  const f = fixture({ load: window => {
    window.webContents.emit('console-message', {}, 3, 'token=SECRET');
    window.webContents.emit('console-message', {}, 1, 'info ignorada');
  } });
  const result = await probeAppReady({ url: 'http://localhost:4200', timeoutMs: 2000 }, f);
  assert.equal(result.ready, true);
  assert.equal(result.warnings.length, 1);
  assert(!JSON.stringify(result).includes('SECRET'));
});

test('falha de navegação ou avaliação pendurada termina em timeout e limpa a janela', async () => {
  for (const options of [{ load: () => { throw new Error('token=SECRET'); }, evaluate: () => ({ ready: false, seen: '/' }) },
    { evaluate: () => new Promise(() => {}) }]) {
    const f = fixture(options);
    const result = await probeAppReady({ url: 'http://localhost:4200', timeoutMs: 400 }, f);
    assert.equal(result.ready, false);
    assert.equal(result.errors.length, 1);
    assert(!JSON.stringify(result).includes('SECRET'));
    assert.equal(f.window.destroyed, true);
  }
});

test('no timeout o motivo vem junto: os erros que o app escreveu no console', async () => {
  const f = fixture({ load: window => { window.webContents.emit('console-message', {}, 3, 'FirebaseError: Missing App configuration value "projectId"'); },
    evaluate: () => ({ ready: false, seen: '/ root=false elements=0 text=0' }) });
  const result = await probeAppReady({ url: 'http://localhost:4200', timeoutMs: 700 }, f);
  assert.equal(result.ready, false);
  assert.match(result.errors[0], /root=false elements=0 text=0\); erros do app: FirebaseError: Missing App configuration value/);
});

const pageWith = (tags, text) => ({
  location: { pathname: '/inicio' },
  document: { body: { innerText: text, querySelectorAll: () => tags.map(tagName => ({ tagName, getClientRects: () => (tagName.startsWith('HIDDEN') ? [] : [{}]) })) } },
});
const visible = tags => vm.runInNewContext(pageRendered, tags);

test('pronto é conteúdo visível, de qualquer framework: texto legível e mais de cinco elementos com tamanho na tela', () => {
  assert.equal(visible(pageWith(['DIV', 'HEADER', 'MAIN', 'P', 'BUTTON', 'SPAN'], 'Bem-vindo')).ready, true);
  assert.deepEqual(visible(pageWith(['DIV', 'DIV', 'DIV', 'DIV', 'DIV', 'DIV'], 'Olá')).seen, '/inicio elements=6 text=3');
});

test('tela em branco, só com script, escondida ou sem texto não é pronta', () => {
  assert.equal(visible(pageWith([], '')).ready, false);
  assert.equal(visible(pageWith(['SCRIPT', 'STYLE', 'LINK', 'META', 'NOSCRIPT', 'DIV', 'DIV'], 'Carregando')).ready, false);
  assert.equal(visible(pageWith(['HIDDEN-DIV', 'HIDDEN-DIV', 'HIDDEN-DIV', 'HIDDEN-DIV', 'HIDDEN-DIV', 'HIDDEN-DIV'], 'Texto')).ready, false);
  assert.equal(visible(pageWith(['DIV', 'DIV', 'DIV', 'DIV', 'DIV', 'DIV'], '   ')).ready, false);
  assert.equal(visible({ location: { pathname: '/' }, document: { body: null } }).ready, false);
});
