import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fixture } from '../../../../support/core/helpers.mjs';
import { allowedFile, extensionOf } from '../../../../../electron/web-sessions/recording/recording-file.mjs';
import { createWebRecorder } from '../../../../../electron/web-sessions/recording/web-recorder.mjs';

const SESSION = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
test('o vídeo da web só é escrito na pasta de vídeos da própria sessão, com extensão de vídeo', () => {
  const dir = `/dados/artifacts/${SESSION}/videos`;
  assert.equal(allowedFile('/dados', SESSION, `${dir}/2026.mp4`), true);
  assert.equal(allowedFile('/dados', SESSION, `${dir}/2026.webm`), true);
  for (const file of [`${dir}/../x.mp4`, `${dir}/sub/x.mp4`, `${dir}/x.sh`, '/etc/passwd', `/dados/artifacts/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/videos/x.mp4`, 'videos/x.mp4', 42])
    assert.equal(allowedFile('/dados', SESSION, file), false, String(file));
  assert.equal(allowedFile('/dados', '../x', `${dir}/x.mp4`), false);
  assert.equal(extensionOf('video/mp4;codecs=avc1.42E01E'), 'mp4');
  assert.equal(extensionOf('video/webm;codecs=vp9'), 'webm');
});

test('janela da sessão que fecha enquanto a gravação começa não deixa a janela oculta nem a gravação para trás', async t => {
  const dataDir = await fixture(t);
  let hiddenDestroyed = false, closed = false;
  class BrowserWindow {
    webContents = { executeJavaScript: async () => 'video/webm' };
    async loadURL() {}
    destroy() { hiddenDestroyed = true; }
  }
  const webContents = { isDestroyed: () => closed, capturePage: async () => { closed = true; return null; }, beginFrameSubscription() { throw new TypeError('Object has been destroyed'); }, once() {} };
  const recorder = createWebRecorder({ BrowserWindow, dataDir });
  await assert.rejects(recorder.start(SESSION, { webContents }, path.join(dataDir, 'artifacts', SESSION, 'videos', 'x')), { code: 'WEB_CONTROL_UNAVAILABLE' });
  assert.equal(hiddenDestroyed, true);
  assert.equal(recorder.has(SESSION), false);
});

/** Um gravador cujo fim só termina quando `flush` é chamado, e uma janela que pode fechar. */
async function slowRecorder(t) {
  const dataDir = await fixture(t);
  const flushes = [], closing = [];
  class BrowserWindow {
    webContents = { executeJavaScript: async script => script.startsWith('window.__runnerRecorder.stop') ? new Promise(resolve => flushes.push(() => resolve([Buffer.from('video').toString('base64')]))) : script.startsWith('window.__runnerRecorder.take') ? [] : 'video/webm' };
    async loadURL() {}
    destroy() {}
  }
  const webContents = { isDestroyed: () => false, capturePage: async () => null, beginFrameSubscription() {}, endFrameSubscription() {}, once: (_event, listener) => closing.push(listener), removeListener: (_event, listener) => closing.splice(closing.indexOf(listener), 1) };
  const recorder = createWebRecorder({ BrowserWindow, dataDir });
  t.after(() => { const left = recorder.stopAll(); for (const flush of flushes) flush(); return left; });
  const file = name => path.join(dataDir, 'artifacts', SESSION, 'videos', name);
  return { recorder, target: { webContents }, file, flushes, closing };
}

test('parar a gravação enquanto a janela que fechou ainda salva o vídeo devolve esse vídeo', async t => {
  const { recorder, target, file, flushes, closing } = await slowRecorder(t);
  await recorder.start(SESSION, target, file('a'));
  closing[0]();
  const asked = recorder.stop(SESSION);
  flushes[0]();
  assert.deepEqual(await asked, { files: [`${file('a')}.webm`] });
});

test('uma gravação já entregue não volta no lugar da seguinte quando a janela fecha', async t => {
  const { recorder, target, file, flushes, closing } = await slowRecorder(t);
  await recorder.start(SESSION, target, file('a'));
  const first = recorder.stop(SESSION);
  flushes[0]();
  await first;
  await recorder.start(SESSION, target, file('b'));
  for (const listener of [...closing]) listener();
  await new Promise(resolve => setImmediate(resolve));
  const asked = recorder.stop(SESSION);
  flushes[1]();
  assert.deepEqual(await asked, { files: [`${file('b')}.webm`] });
});

test('o Runner que fecha e a sessão que para pedem o mesmo vídeo: os dois terminam com ele', async t => {
  const { recorder, target, file, flushes } = await slowRecorder(t);
  await recorder.start(SESSION, target, file('a'));
  const all = recorder.stopAll(), asked = recorder.stop(SESSION);
  flushes[0]();
  assert.deepEqual(await asked, { files: [`${file('a')}.webm`] });
  await all;
});
