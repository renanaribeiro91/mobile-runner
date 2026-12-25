import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { isRunnerEndpointUrl } from '../../../../shared/domain/network/network-endpoint.mjs';
import { beaconScript } from '../../../observation/infrastructure/capture/page/page-bootstrap.mjs';
import { allowDevServerAccess, enableWebViewDebugging } from '../../../source/infrastructure/live-sync/live-reload.mjs';

const PUBLIC_INDEX = { android: 'android/app/src/main/assets/public/index.html', ios: 'ios/App/App/public/index.html' };
const RUNTIME_CONFIG = { android: 'android/app/src/main/assets/capacitor.config.json' };

/**
 * Adds the Runner's observer to the build copy of a packaged app (never to the project): the page reports its console, network and errors to `url` while the Runner
 * answers there and does nothing otherwise. The app stays packaged and complete; nothing in it points at the Runner except that one optional report address.
 */
export async function embedObserver({ work, platform, url }) {
  requireCondition(isRunnerEndpointUrl(url), 'NATIVE_SERVER_OVERRIDE_UNSAFE');
  const index = path.join(work, PUBLIC_INDEX[platform]);
  const html = await readFile(index, 'utf8');
  // A strict CSP (script-src 'self', typical of production pages) blocks an inline script and calls to another host: the script goes in as a file of the app and the CSP of the copy learns the report address.
  const file = '__runner-observe.js';
  await writeFile(path.join(path.dirname(index), file), beaconScript(url));
  await writeFile(index, allowReportAddress(injectScriptFile(html, file), new URL(url).origin));
  if (platform === 'android') {
    const file = path.join(work, RUNTIME_CONFIG.android);
    const config = JSON.parse(await readFile(file, 'utf8'));
    await writeFile(file, JSON.stringify({ ...config, android: { ...config.android, allowMixedContent: true } }, null, 2), { mode: 0o600 });
  }
  await enableWebViewDebugging(work, platform);
  await allowDevServerAccess(work, platform, 'Observação do app pelo Mobile Runner');
}

const injectScriptFile = (html, file) => {
  const tag = `<script src="${file}"></script>`;
  const head = /<head(\s[^>]*)?>/i.exec(html);
  return head ? html.slice(0, head.index + head[0].length) + tag + html.slice(head.index + head[0].length) : tag + html;
};

/** Adds the report address to `connect-src` of the page's CSP meta (taking the `default-src` sources when the page has no `connect-src`). Pages without CSP are left as they are. */
export function allowReportAddress(html, origin) {
  return html.replace(/(<meta\b[^>]*http-equiv=["']Content-Security-Policy["'][^>]*content=)(["'])((?:(?!\2)[\s\S])*)\2/i, (whole, before, quote, policy) => {
    const directives = policy.split(';').map(item => item.trim()).filter(Boolean);
    const sources = name => directives.find(item => item.split(/\s+/)[0].toLowerCase() === name)?.split(/\s+/).slice(1);
    const connect = sources('connect-src') ?? sources('default-src');
    if (!connect) return whole;
    const next = ['connect-src', ...connect, origin].join(' ');
    return `${before}${quote}${[...directives.filter(item => item.split(/\s+/)[0].toLowerCase() !== 'connect-src'), next].join('; ')}${quote}`;
  });
}
