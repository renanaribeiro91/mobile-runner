// @ts-check
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { HTTP_ADDRESS, DEEP_LINK } from './page-navigation.constants.mjs';
import { NO_PAGE_BEFORE, NO_PAGE_AFTER } from '../../../domain/control/environment/device-answers.constants.mjs';

/** The page's history: the protocol's own list when it has one, otherwise what the page itself says (location and how many entries the history holds). @param {(method: string, params?: object) => Promise<any>} run */
async function historyOf(run) {
  try { const { currentIndex, entries } = await run('Page.getNavigationHistory'); if (Array.isArray(entries)) return { currentIndex, entries }; } catch { /* a protocol without the history list */ }
  try {
    const { result } = await run('Runtime.evaluate', { expression: 'JSON.stringify({ u: location.href, n: history.length })', returnByValue: true });
    const { u, n } = JSON.parse(result.value);
    return { script: true, url: u, length: n };
  } catch { return null; }
}

/**
 * Where the app is and which way the person can go from there, for the address bar. `run` is null for a native screen (no WebView).
 * @param {{ run: ((method: string, params?: object) => Promise<any>) | null, platform?: string, url?: string | null, serverUrl?: string }} input
 */
export async function readPage({ run, platform, url = null, serverUrl }) {
  if (!run) return { url, webview: false, canGoBack: platform === 'android', canGoForward: false };
  const history = await historyOf(run);
  if (!history) return platform === 'web' ? { url: url ?? serverUrl ?? null, webview: true, canGoBack: false, canGoForward: false }
    : { url, webview: true, canGoBack: false, canGoForward: false, note: 'Não foi possível ler o histórico da página agora.' };
  if ('script' in history) return { url: history.url ?? url, webview: true, canGoBack: history.length > 1, canGoForward: true };
  return { url: history.entries[history.currentIndex]?.url ?? url, webview: true, canGoBack: history.currentIndex > 0, canGoForward: history.currentIndex < history.entries.length - 1 };
}

/**
 * Back, forward, reload or a typed address: the WebView's own history and navigation when there is a WebView, the device's Back key and deep links otherwise.
 * @param {{ run: ((method: string, params?: object) => Promise<any>) | null, platform?: string, control: { send: Function, operate: Function }, action: string, url?: string }} input
 */
export async function navigatePage({ run, platform, control, action, url }) {
  const by = 'person';
  // No reading before the key: on iOS the Back key is refused as missing, and a reading would open the device automator for nothing.
  const back = () => control.send('press', { key: 'back', check: false }, { by });
  if (action === 'go') {
    const address = String(url ?? '').trim();
    if (HTTP_ADDRESS.test(address) && run) {
      const { errorText } = await run('Page.navigate', { url: address });
      if (errorText) throw new RunnerError('DEVICE_OPERATION_FAILED', { reason: 'O app não conseguiu abrir o endereço.' });
    } else if (platform === 'web') throw new RunnerError('ARGUMENT_INVALID', { reason: 'Na web o endereço começa com http:// ou https://.' });
    else if (DEEP_LINK.test(address)) await control.operate('app', 'open_url', { params: { url: address } }, { by, confirmed: true });
    else throw new RunnerError('ARGUMENT_INVALID', { reason: 'Escreva um endereço com http://, https:// ou o esquema do app.' });
  } else if (run && action === 'reload') {
    try { await run('Page.reload'); } catch { await run('Runtime.evaluate', { expression: 'location.reload()' }); }
  } else if (run) {
    const history = await historyOf(run);
    if (history && 'script' in history) await run('Runtime.evaluate', { expression: action === 'back' ? 'history.back()' : 'history.forward()' });
    else {
      const target = history?.entries?.[history.currentIndex + (action === 'back' ? -1 : 1)];
      if (target) await run('Page.navigateToHistoryEntry', { entryId: target.id });
      else if (action === 'back' && platform !== 'web') await back();
      else throw new RunnerError('OPERATION_UNSUPPORTED', { reason: action === 'back' ? NO_PAGE_BEFORE : NO_PAGE_AFTER });
    }
  } else if (action === 'back') await back();
  else throw new RunnerError('OPERATION_UNSUPPORTED', { reason: 'Esta tela não é uma página: só o botão Voltar vale aqui.' });
  return { done: true };
}
