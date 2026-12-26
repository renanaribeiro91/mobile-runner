/**
 * Sends a moving value to the device without ever queueing: one send per frame at most and one in flight, and while it is answered only the newest value waits.
 * `send` answers its own failures.
 */
export function latestPerFrame<T>(send: (value: T) => Promise<unknown>) {
  let next: T | null = null;
  let frame = 0;
  let busy = false;
  function flush() {
    frame = 0;
    const value = next;
    if (value === null || busy) return;
    next = null; busy = true;
    void send(value).finally(() => {
      busy = false;
      if (next !== null && !frame) frame = requestAnimationFrame(flush);
    });
  }
  return {
    push(value: T) { next = value; if (!frame) frame = requestAnimationFrame(flush); },
    /** Drops what was waiting to be sent. */
    stop() { cancelAnimationFrame(frame); frame = 0; next = null; },
  };
}
