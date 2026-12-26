// @ts-check
import { SLOW_BACKOFF_CAP } from '../watch/device-watch.constants.mjs';

/**
 * The slower read of iPhones and booted Simulators (devicectl, a spawn): on an event (`settle`), on demand (`read`) and, while started, on a long interval that grows while nothing changes.
 * `changed()` is a text that differs when the view did.
 * @param {{ iphones: () => Promise<any[] | null>, simulators: () => Promise<string[] | null>, allowed: () => boolean, watched: () => boolean, onRead: (ios: any[] | null, booted: string[] | null) => void, changed: () => string, slowMs: number, settleMs: number }} deps
 */
export function createIphoneReader({ iphones, simulators, allowed, watched, onRead, changed, slowMs, settleMs }) {
  let slowTimer; let slowDelay = slowMs; let settleTimer; let reading = false; let again = false; let generation = 0; let reads = 0;
  let inflight = Promise.resolve();
  /** One read at a time; asking while one runs waits for it and, if something changed meanwhile, reads once more. A result that arrives after stop() is dropped. */
  function read() {
    if (!allowed()) return Promise.resolve();
    if (reading) { again = true; return inflight; }
    reading = true;
    const mine = generation;
    inflight = (async () => {
      try { reads++; const [found, running] = await Promise.all([iphones(), simulators().catch(() => null)]); if (mine === generation) onRead(found, running); }
      catch { /* An unreadable devicectl leaves the last known phones. */ }
      finally { if (mine === generation) { reading = false; if (again) { again = false; void read(); } } }
    })();
    return inflight;
  }
  return {
    read,
    reads: () => reads,
    settle: () => { if (!watched()) return; clearTimeout(settleTimer); settleTimer = setTimeout(() => { void read(); }, settleMs); },
    start() {
      void read();
      // Simulators and Xcode devices give no event: they are asked again, less often each time nothing changed (back to `slowMs` once something did).
      slowDelay = slowMs;
      const mine = generation;
      const slow = () => {
        slowTimer = setTimeout(async () => {
          const before = changed();
          await read();
          slowDelay = changed() !== before ? slowMs : Math.min(slowDelay * 2, slowMs * SLOW_BACKOFF_CAP);
          // A stop (and maybe a new start) during the read: this chain is over, the new one belongs to the new generation.
          if (mine === generation) slow();
        }, slowDelay);
      };
      slow();
    },
    stop() { generation++; reading = false; again = false; clearTimeout(slowTimer); clearTimeout(settleTimer); },
  };
}
