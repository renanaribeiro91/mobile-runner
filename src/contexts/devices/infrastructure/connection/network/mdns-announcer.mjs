// @ts-check
import { lanInterface } from '../../../../device-route/infrastructure/dns/endpoint-resolver.mjs';
import { mdnsEars } from './mdns-ears.mjs';
import { announcement, askedIn } from './mdns-packet.mjs';
import { MDNS, TELL_MS } from './mdns.constants.mjs';

/**
 * Offers services of this computer to the local network until `stop`, the same way on every system and with nothing installed: told at once, on every question and again from time to time.
 * It leaves from this computer's address there, so a VPN does not take it, and follows that address when it changes.
 * @param {{ services: import('./mdns-packet.mjs').Service[], host: string, port: number, to?: { host: string, port: number }, address?: () => string | undefined }} options
 */
export function announceServices({ services, host, port, to = MDNS, address = () => lanInterface()?.address }) {
  const mine = new Set([`${host}.local`, ...services.flatMap(({ type, instance }) => [`${type}.local`, `${instance}.${type}.local`])].map(name => name.toLowerCase()));
  let stopped = false;
  /** @param {number} [seconds] */
  const tell = async seconds => {
    const from = address();
    if (!from) return;
    const ears = mdnsEars(from, to);
    try { await ears.ready; } catch { return; }
    if (stopped && seconds !== 0) return;
    ears.join();
    if (!stopped) ears.hears.add(hear);
    if (!ears.closed) try { ears.network.send(announcement({ services, host, address: from, port, seconds }), to.port, to.host, () => {}); } catch { /* the address is gone: told again soon */ }
  };
  const hear = (/** @type {Buffer} */ packet) => { if (askedIn(packet).some(name => mine.has(name))) void tell(); };
  void tell();
  const timer = setInterval(() => void tell(), TELL_MS);
  timer.unref();
  return { stop() {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    const from = address();
    if (from) mdnsEars(from, to).hears.delete(hear);
    void tell(0);
  } };
}
