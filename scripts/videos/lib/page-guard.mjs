import { PATH_PATTERN, SECRET_PATTERN, NETWORK_PATTERN } from './privacy.constants.mjs';

// Roda dentro da página. Desfoca (blur) todo elemento visível com caminho/segredo/rede privada,
// remove tooltips (title) e expõe window.__videoScan() com o que continua legível.
function install(sources, literals) {
  const re = new RegExp(`(?:${sources.join('|')})`, 'i');
  const bad = text => re.test(text) || literals.some(l => l && text.includes(l));
  const MASK = 'blur(9px)';
  const skip = el => el.closest?.('#__video-caption');
  const masked = el => { for (let n = el; n && n.nodeType === 1; n = n.parentElement) if (n.dataset?.videoMasked === '1') return true; return false; };
  const mask = el => { el.dataset.videoMasked = '1'; el.style.setProperty('filter', MASK, 'important'); el.style.setProperty('user-select', 'none', 'important'); };
  const offenders = () => {
    const hits = [];
    document.querySelectorAll('[title]').forEach(el => { el.removeAttribute('title'); });
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (el && !skip(el) && el.checkVisibility?.() !== false && bad(n.nodeValue)) hits.push(el);
    }
    document.querySelectorAll('input,textarea').forEach(el => {
      if (el.checkVisibility?.() !== false && el.type !== 'password' && (bad(el.value) || bad(el.placeholder))) hits.push(el);
    });
    document.querySelectorAll('[aria-label],[alt]').forEach(el => {
      if (!skip(el) && el.checkVisibility?.() !== false && (bad(el.getAttribute('aria-label') ?? '') || bad(el.getAttribute('alt') ?? ''))) hits.push(el);
    });
    return hits;
  };
  const sweep = () => { for (const el of offenders()) if (!masked(el)) mask(el); };
  // Inputs de pasta ficam desfocados desde o início (antes de qualquer digitação).
  window.__videoMaskInput = selector => document.querySelectorAll(selector).forEach(mask);
  window.__videoScan = () => offenders().filter(el => !masked(el)).map(el => (el.tagName + ':' + (el.id || el.textContent || '').slice(0, 40)));
  window.__videoSweep = sweep;
  window.__videoCaption = text => {
    let box = document.getElementById('__video-caption');
    if (!box) {
      box = document.createElement('div'); box.id = '__video-caption'; box.setAttribute('aria-hidden', 'true');
      box.style.cssText = 'position:fixed;left:50%;bottom:14px;transform:translateX(-50%);z-index:2147483647;max-width:70%;padding:8px 16px;border-radius:8px;background:rgba(20,24,31,.86);color:#fff;font:600 15px system-ui,sans-serif;pointer-events:none;text-align:center';
      document.documentElement.appendChild(box);
    }
    box.textContent = text; box.style.display = text ? 'block' : 'none';
  };
  const start = () => {
    new MutationObserver(sweep).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['value', 'title'] });
    document.addEventListener('input', sweep, true); sweep();
  };
  if (document.body) start(); else addEventListener('DOMContentLoaded', start);
}

export const guardScript = literals => `(${install.toString()})(${JSON.stringify([PATH_PATTERN, SECRET_PATTERN, NETWORK_PATTERN])}, ${JSON.stringify(literals)})`;
