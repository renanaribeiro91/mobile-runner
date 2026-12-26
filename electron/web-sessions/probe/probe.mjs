import { sanitizeLogEvent } from '../../../src/shared/text/secrets/sanitize.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import { PROBE_PARTITION } from './app-ready.constants.mjs';

// Rendered = the page painted visible content: text a person can read and more than a handful of elements with a size on screen.
// Any framework passes; an empty shell, or a page only a spinner has drawn, does not. The script runs in the probed page.
export const pageRendered = `(() => {
  const body = document.body;
  const skipped = ['SCRIPT', 'STYLE', 'NOSCRIPT', 'LINK', 'META', 'TEMPLATE'];
  const elements = body ? [...body.querySelectorAll('*')].filter(item => !skipped.includes(item.tagName) && item.getClientRects().length > 0).length : 0;
  const text = body ? body.innerText.trim().length : 0;
  return { ready: elements > 5 && text > 0, seen: location.pathname + ' elements=' + elements + ' text=' + text };
})()`;

// Uses webContents APIs only: a CDP Runtime.evaluate sent before navigation can stay pending forever.
export async function probeAppReady({ url, timeoutMs }, { BrowserWindow, proxy }) {
  const errors = [];
  const warnings = [];
  let window;
  let timer;
  let finished = false;
  let lastSeen = 'nada avaliado';
  const record = message => { if (!finished) errors.push(sanitizeLogEvent({ message }).message); };
  const onConsole = (_event, level, message) => {
    if (!finished && level >= 3 && warnings.length < 20) warnings.push(sanitizeLogEvent({ message: String(message) }).message);
  };
  const evaluate = () => Promise.race([
    window.webContents.executeJavaScript(pageRendered, true).catch(() => null),
    delay(3000).then(() => null),
  ]);
  try {
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error('invalid timeout');
    await Promise.race([
      (async () => {
        // Own in-memory partition: the Runner UI's CSP (defaultSession) must not block the probed app's network.
        // Hidden windows throttle requestAnimationFrame; Ionic only reveals components after a frame.
        window = new BrowserWindow({ show: false, webPreferences: { partition: PROBE_PARTITION, backgroundThrottling: false,
          contextIsolation: true, nodeIntegration: false, sandbox: true } });
        window.webContents.on('console-message', onConsole);
        // Same name resolution as the session window: without it a VPN-denied host (an MFE remote) leaves the probe blank.
        const tunnel = await proxy().catch(() => null);
        if (tunnel) await window.webContents.session.setProxy({ proxyRules: `https=http://127.0.0.1:${tunnel.port}` }).catch(() => {});
        // Dev servers keep connections open (HMR, analytics), so did-finish-load may never fire; rendering decides.
        window.loadURL(url).catch(() => {});
        while (!finished) {
          const state = await evaluate();
          if (state?.seen) lastSeen = state.seen;
          if (state?.ready === true) {
            await delay(250);
            if ((await evaluate())?.ready === true) return;
          }
          await delay(500);
        }
      })(),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), timeoutMs); }),
    ]);
  } catch (error) {
    const appErrors = warnings.slice(0, 2).map(item => item.split('\n')[0].slice(0, 160)).join(' | ');
    record(error?.message === 'timeout' ? `Tempo limite do probe excedido (último estado: ${lastSeen})${appErrors ? `; erros do app: ${appErrors}` : ''}` : 'Falha ao executar probe');
  } finally {
    clearTimeout(timer);
    finished = true;
    if (window) {
      try { window.webContents.removeListener('console-message', onConsole); if (!window.isDestroyed()) window.destroy(); }
      catch { errors.push('Falha ao destruir janela do probe'); }
    }
  }
  return { ready: errors.length === 0, errors, warnings };
}
