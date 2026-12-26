import { AGENT_BELL_PATH, AGENT_SCRIPT_PATH, OBSERVE_REPORT_PATH } from '../../../../../device-route/domain/observed-page.constants.mjs';

/** Defines `push(event)`: what the page scripts hand over is delivered in batches, retried when the Runner does not answer. */
export const deliveryScript = beaconUrl => `  var queue = [], timer = null, sending = false, dropped = 0, post = window.fetch ? window.fetch.bind(window) : null;
  function later(ms) { if (!timer) timer = setTimeout(flush, ms); }
  function flush() {
    timer = null;
    if (!queue.length || !post || sending) return;
    if (dropped) { queue.unshift({ kind: 'console', level: 'warn', text: dropped + ' eventos não registrados' }); dropped = 0; }
    var batch = queue.splice(0, 100), now = Date.now();
    // The phone's clock is not the computer's: each event says how long ago it was.
    batch.forEach(function (event) { if (event.t) event.age = now - event.t; });
    var body = JSON.stringify({ events: batch });
    sending = true;
    // A failed delivery (the Runner is closed, the network blinked) is retried with the same events; the app never notices. keepalive refuses bodies over 64 KiB, so only small ones ask for it.
    var failed = function () { queue.unshift.apply(queue, batch); sending = false; later(3000); };
    try {
${beaconUrl ? `      post('${beaconUrl}', { method: 'POST', mode: 'no-cors', keepalive: body.length < 20000, headers: { 'content-type': 'text/plain' }, body: body })` : `      post('${OBSERVE_REPORT_PATH}', { method: 'POST', keepalive: body.length < 20000, headers: { 'content-type': 'application/json' }, body: body })`}
        .then(function () { sending = false; if (queue.length) later(300); }, failed);
    } catch (e) { failed(); }
  }
  function push(event) { event.t = Date.now(); if (queue.length >= 5000) { dropped++; return; } queue.push(event); later(300); }
`;

/** The inspector's agent, loaded only when the Runner asks; a packaged app has no route to be asked by. */
export const bellScript = `  // The inspector's agent loads only when the Runner rings this bell; with nobody inspecting, the cost is one idle connection. Only the app's own page answers: a frame inside it would take the inspector's link away from it.
  if (window.EventSource && document.head && window.top === window) {
    var bell = new EventSource('${AGENT_BELL_PATH}');
    bell.onmessage = function (event) {
      if (event.data !== 'load') return;
      if (window.__runnerAgent) { window.__runnerAgent.connect(); return; }
      var tag = document.createElement('script'); tag.src = '${AGENT_SCRIPT_PATH}'; document.head.appendChild(tag);
    };
  }
`;
