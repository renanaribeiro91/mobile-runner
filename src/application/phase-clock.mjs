// @ts-check
const isStep = code => /^PHASE_/.test(code) && code !== 'PHASE_APP_OBSERVE';

/**
 * Times the steps of a session start. A step runs from its marker to the moment `stop` is called or the next step starts, so a wait that follows is never counted
 * inside it. Markers that keep talking while the app runs (PHASE_APP_OBSERVE) are not steps.
 */
export function createPhaseClock() {
  let since;
  const took = now => {
    if (!since) return null;
    const seconds = (now - since.at) / 1000;
    const message = `${since.label} levou ${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)} s.`;
    since = undefined;
    return message;
  };
  return {
    /** The timing line of the step that just ended, when `code` starts a new one. */
    start(code, message, now) {
      if (!isStep(code)) return null;
      const previous = took(now);
      since = { at: now, label: message.replace(/\s*\(.*$/, '').replace(/[.:]$/, '').slice(0, 80) };
      return previous;
    },
    stop: now => took(now),
  };
}
