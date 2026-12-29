/** Hands the page's address to `push` whenever it changes. */
export const locationScript = `  // Where the page is, for the app's address bar: a route change inside the document never crosses the network, and not every protocol announces it (the iPhone's does not).
  function where(loaded) { try { push({ kind: 'location', url: location.href, secure: window.isSecureContext !== false, loaded: loaded === true && window.top === window }); } catch (e) {} }
  try {
    ['pushState', 'replaceState'].forEach(function (name) {
      var original = history[name];
      if (typeof original === 'function') history[name] = function () { var result = original.apply(this, arguments); where(); return result; };
    });
    window.addEventListener('popstate', where); window.addEventListener('hashchange', where);
    where(true);
  } catch (e) {}
`;
