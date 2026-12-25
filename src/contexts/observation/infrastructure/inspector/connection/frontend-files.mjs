// @ts-check
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { MIME, DOC_LINKS } from './hub.constants.mjs';

/**
 * Serves the packaged DevTools frontend: only under the secret path of an open inspector (`known`), with the Runner's own start script in its page.
 * @param {{ assetsDir: string, host: string, known: (token: string) => boolean }} options
 */
export function createFrontendFiles({ assetsDir, host, known }) {
  const csp = (/** @type {number} */ port, /** @type {string} */ hashes) => [`default-src 'self'`, `script-src 'self' 'wasm-unsafe-eval'${hashes}`, `style-src 'self' 'unsafe-inline'`, `img-src 'self' data: blob:`, `font-src 'self' data:`,
    `connect-src 'self' ws://${host}:${port}`, `worker-src 'self' blob:`, `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`, `frame-ancestors runner://app http://localhost:* http://127.0.0.1:*`].join('; ');

  async function serve(/** @type {import('node:http').IncomingMessage} */ req, /** @type {import('node:http').ServerResponse} */ res, /** @type {number} */ port) {
    const url = new URL(req.url ?? '/', `http://${host}:${port}`);
    const [, token = '', area, ...rest] = url.pathname.split('/');
    if (req.headers.host !== `${host}:${port}` || !known(token) || area !== 'ui' || req.method !== 'GET') { res.writeHead(404).end(); return; }
    let file;
    try { file = path.normalize(path.join(assetsDir, ...rest.map(decodeURIComponent))); } catch { res.writeHead(404).end(); return; }
    if (!file.startsWith(assetsDir + path.sep)) { res.writeHead(404).end(); return; }
    try {
      let body = await readFile(file);
      // The frontend offers to switch to the browser's language on every fresh origin: the Runner answers that once, before it loads, so nobody has to click it away.
      if (path.basename(file) === 'chii_app.html') body = Buffer.from(body.toString('utf8').replace(/<html[^>]*>/i, tag => `${tag}<script>try{localStorage.setItem('disableLocaleInfoBar','true');var theme=new URLSearchParams(location.search).get('theme');if(theme)localStorage.setItem('uiTheme',JSON.stringify(theme==='dark'?'dark':'default'))}catch(e){}
// The Runner shows one flat tab per tool, so the frontend's own top tab strip (and the "more tabs" button) is hidden, but the select-an-element button stays; the panel to show comes in the address (panel=).
// Links to documentation sites (Learn more) are hidden everywhere: they would leave the Runner.
function theme_css(){try{var t=JSON.parse(new URLSearchParams(location.search).get('tokens')||'null');if(!t)return '';var v={'--color-background':t.base,'--color-background-elevation-0':t.base,'--color-background-elevation-1':t.panel,'--color-background-elevation-2':t.raised,'--color-background-highlight':t.selected,'--color-details-hairline':t.line,'--color-details-hairline-light':t.line,'--color-text-primary':t.text,'--color-text-secondary':t.muted,'--sys-color-base':t.base,'--sys-color-base-container':t.panel,'--sys-color-cdt-base-container':t.panel,'--sys-color-surface':t.base,'--sys-color-surface1':t.panel,'--sys-color-surface2':t.raised,'--sys-color-surface3':t.raised,'--sys-color-surface-variant':t.panel,'--sys-color-neutral-container':t.panel,'--sys-color-neutral-outline':t.line,'--sys-color-divider':t.line,'--sys-color-outline':t.line,'--sys-color-on-surface':t.text,'--sys-color-on-surface-subtle':t.muted,'--sys-color-tonal-container':t.selected,'--sys-color-state-hover-on-subtle':t.selected,'--sys-color-primary':t.accent};return 'html:root,:host{'+Object.keys(v).map(function(k){return k+':'+v[k]+'!important'}).join(';')+'}body{background:'+t.base+'!important}';}catch(e){return '';}}
(function(){var docs=${JSON.stringify(DOC_LINKS)}.map(function(host){return 'x-link[href*="'+host+'"],a[href*="'+host+'"]';}).join(',')+'{display:none!important}';var css=':host(.main-tabbed-pane) .tabbed-pane-header-contents,:host(.main-tabbed-pane) .tabbed-pane-right-toolbar{display:none!important}:host(.main-tabbed-pane) .tabbed-pane-header{min-height:0;border:0}[aria-label="Toggle screencast"]{display:none!important}#tab-navigator-overrides,#tab-navigator-contentScripts,#tab-navigator-snippets{display:none!important}'+docs;var attach=Element.prototype.attachShadow;Element.prototype.attachShadow=function(init){var root=attach.call(this,init);var style=document.createElement('style');style.textContent=css+theme_css();root.appendChild(style);return root;};var top=document.createElement('style');top.textContent=docs+theme_css();document.documentElement.appendChild(top);})();</script>`));
      const type = /** @type {Record<string, string>} */ (MIME)[path.extname(file)] ?? 'application/octet-stream';
      let hashes = '';
      if (type.startsWith('text/html')) {
        const inline = [...body.toString('utf8').matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(match => ` 'sha256-${createHash('sha256').update(match[1]).digest('base64')}'`);
        hashes = inline.join('');
      }
      res.writeHead(200, { 'content-type': type, 'content-security-policy': csp(port, hashes), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' }).end(body);
    } catch { res.writeHead(404).end(); }
  }

  return serve;
}
