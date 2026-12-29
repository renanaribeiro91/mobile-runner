// @ts-check
/**
 * What the person did in the page, named the way the screen names it: a tap by its button, a field by its label, and what the tap changed (a new title, a warning).
 * What is typed never leaves the page. It listens and nothing else: the app's own handling is untouched, and with no tap it costs nothing.
 * @param {string} report the statement that hands `step` over
 */
export const stepsScript = report => `(function () {
  if (window.__runnerSteps || typeof document === 'undefined' || !document.addEventListener) return;
  window.__runnerSteps = 1;
  function send(step) { try { step.kind = 'step'; ${report} } catch (e) {} }
  var CLICKABLE = 'button,a,summary,select,option,[role=button],[role=link],[role=tab],[role=menuitem],[role=option],[role=checkbox],[role=radio],[role=switch],ion-button,ion-tab-button,ion-item,ion-card,ion-chip,ion-back-button,ion-menu-button,ion-segment-button,ion-fab-button,input[type=submit],input[type=button]';
  var FIELD = 'input:not([type=submit]):not([type=button]),textarea,select,ion-input,ion-textarea,ion-select,[contenteditable]:not([contenteditable=false])';
  function clean(text) { text = String(text || '').replace(/\\s+/g, ' ').trim(); return text.length > 60 ? text.slice(0, 59) + '…' : text; }
  function attr(el, name) { return el.getAttribute && el.getAttribute(name) || ''; }
  function visible(el) { return !!(el && el.getClientRects && el.getClientRects().length); }
  function fieldName(el) {
    var host = el.closest && el.closest('ion-input,ion-textarea,ion-select,ion-checkbox,ion-toggle,ion-radio') || el, item = el.closest && el.closest('ion-item'), by = attr(el, 'aria-labelledby'), own = el.labels && el.labels[0];
    return clean(attr(el, 'aria-label') || (by && document.getElementById(by) || {}).textContent || (own && own !== el && own.querySelector && own.childElementCount < 6 && own.innerText) || attr(host, 'label') || host.label || attr(host, 'aria-label')
      || attr(el, 'placeholder') || attr(host, 'placeholder') || (item && item.querySelector('ion-label') || {}).textContent || attr(el, 'name') || attr(host, 'name'));
  }
  function nameOf(el) {
    var picture = el.querySelector && el.querySelector('img[alt],svg[aria-label],ion-icon');
    var own = clean(attr(el, 'aria-label') || (/^input$/i.test(el.tagName) ? el.value : el.innerText || el.textContent) || attr(el, 'title') || (picture && (attr(picture, 'alt') || attr(picture, 'aria-label') || attr(picture, 'name'))));
    // The button inside a component (ion-button, ion-item) is empty: its words belong to the component around it.
    var host = !own && el.querySelector && el.querySelector('slot') && el.getRootNode && el.getRootNode().host;
    return host ? nameOf(host) : own;
  }
  // A key of a keypad drawn by the app (a PIN, a password): one character, digits as "1 ou 5", or a digit spelled out. It counts as typing.
  function isKey(name) { return name.length === 1 || /^\\d[\\d\\s,.\\/|-]*(?:(?:ou|or|e)\\s*\\d+)*$/i.test(name) && name.length <= 12 || /^(?:zero|um|dois|tr[eê]s|quatro|cinco|seis|sete|oito|nove|one|two|three|four|five|six|seven|eight|nine)$/i.test(name); }
  function shown() {
    var heads = [].slice.call(document.querySelectorAll('ion-title,h1,[role=heading]')).filter(visible), alerts = [].slice.call(document.querySelectorAll('ion-toast,ion-alert,[role=alert],[role=alertdialog],[role=dialog],dialog[open],.toast')).filter(visible);
    return { title: heads.length ? clean(heads[heads.length - 1].textContent) : '', alert: alerts.length ? clean((alerts[alerts.length - 1].header || '') + ' ' + (alerts[alerts.length - 1].message || alerts[alerts.length - 1].innerText || '')) : '' };
  }
  var before = null, looks = [];
  function look() {
    var now = shown(), change = {};
    if (before && now.title && now.title !== before.title) change.title = now.title;
    if (before && now.alert && now.alert !== before.alert) change.alert = now.alert;
    before = now;
    if (change.title || change.alert) { change.action = 'screen'; send(change); }
  }
  // What a tap changes comes at its own pace (an animation, an answer from the server): looked at three times and never again until the next tap.
  function watch() { looks.forEach(clearTimeout); before = shown(); looks = [400, 1500, 4000].map(function (ms) { return setTimeout(look, ms); }); }
  document.addEventListener('click', function (event) {
    // The person's click on the picture of the Runner is played by the page (page-hand-script.mjs).
    if (!event.isTrusted && !event.__runnerHand) return;
    var path = event.composedPath ? event.composedPath() : [event.target], target = path[0], el = null;
    for (var i = 0; i < path.length && !el; i++) if (path[i].matches && path[i].matches(CLICKABLE)) el = path[i];
    if (target.closest && target.closest(FIELD) && !(el && /^(button|a)$/i.test(el.tagName))) return;
    if (!el && target.closest && target.closest('label')) return;
    watch();
    var name = nameOf(el || target);
    send(isKey(name) ? { action: 'keys' } : { action: 'tap', name: name, link: !!el });
  }, true);
  document.addEventListener('change', function (event) {
    var el = event.composedPath ? event.composedPath()[0] : event.target;
    if (!el || !el.matches || !el.matches('input,textarea,select')) return;
    if (/^(checkbox|radio)$/i.test(el.type)) { watch(); send({ action: 'check', name: fieldName(el), on: el.checked }); }
    else send({ action: 'fill', name: fieldName(el), chosen: /^select$/i.test(el.tagName) });
  }, true);
  document.addEventListener('visibilitychange', function () { send({ action: document.hidden ? 'away' : 'back' }); }, true);
})();
`;

/**
 * What the app asks of the phone through its native bridge (Capacitor), on Android and iPhone alike: camera, gallery and browser, permissions with their answer, the app's own notifications and its analytics.
 * Defines `bridgeStep(plugin, method, options, promise)` and `bridgeListener(plugin, method, options, callback)` over a `push(step)` of the page script.
 */
export const bridgeStepsScript = `
  function step(event) { try { event.kind = 'step'; push(event); } catch (e) {} }
  // The event as the app sent it; one too big, or that is not plain data, goes by its name alone.
  function inside(options) { try { var text = JSON.stringify(options); return text.length > 20000 ? undefined : JSON.parse(text); } catch (e) { return undefined; } }
  function bridgeStep(plugin, method, options, promise) {
    var place = plugin === 'Camera' ? (/pick|gallery/i.test(method) || options && options.source === 'PHOTOS' ? 'gallery' : /getPhoto|take/i.test(method) ? 'camera' : '') : plugin === 'BarcodeScanner' && /scan/i.test(method) ? 'camera' : plugin === 'Browser' && method === 'open' ? 'browser' : /FilePicker/.test(plugin) && /pick/i.test(method) ? 'files' : '';
    if (place) { step({ action: 'away', place: place }); if (place !== 'browser') { var back = function () { step({ action: 'back' }); }; promise.then(back, back); } }
    else if (/^request\\w*Permissions?$/i.test(method)) promise.then(function (answer) {
      var values = answer && typeof answer === 'object' ? Object.keys(answer).map(function (key) { return String(answer[key]); }) : [];
      step({ action: 'permission', name: plugin, answer: values.indexOf('granted') >= 0 || values.indexOf('limited') >= 0 ? 'granted' : values.indexOf('denied') >= 0 ? 'denied' : '' });
    }, function () {});
    else if (/analytics/i.test(plugin) && /^(logEvent|track|trackEvent|setCurrentScreen|setScreenName)$/i.test(method)) step({ action: 'analytics', name: String(options && (options.name || options.event || options.eventName || options.screenName) || method), data: inside(options) });
  }
  function bridgeListener(plugin, method, options, callback) {
    if (method !== 'addListener' || typeof callback !== 'function' || !/notification|messaging/i.test(plugin) || !/received/i.test(String(options && options.eventName))) return callback;
    return function (event) { try { var shown = event && (event.notification || event); step({ action: 'notification', name: String(shown && shown.title || '') }); } catch (e) {} return callback.apply(this, arguments); };
  }
`;
