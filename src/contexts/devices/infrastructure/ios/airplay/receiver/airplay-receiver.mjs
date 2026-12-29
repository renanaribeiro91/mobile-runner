// @ts-check
import net from 'node:net';
import { announceServices } from '../../../connection/network/mdns-announcer.mjs';
import { receiverIdentity, servicesOf } from '../identity/airplay-identity.mjs';
import { watchReceiverName } from '../identity/airplay-name.mjs';
import { serveAirplay } from '../protocol/airplay-connection.mjs';
import { LINGER_MS, MAX_KEPT } from './airplay-receiver.constants.mjs';

/** @typedef {{ key: boolean, data: Uint8Array }} Picture */
/** @typedef {{ onOpen: () => void, onFrame: (frame: any) => void, onEnd: () => void, onName?: () => void }} Viewer */
/** @typedef {{ viewers: Set<Viewer>, leave?: () => void, size?: { width: number, height: number }, kept: Picture[], bytes: number, complete: boolean, timer?: ReturnType<typeof setTimeout> }} Line */

const tidy = (/** @type {string} */ name) => name.normalize();
const frameOf = (/** @type {Picture} */ picture) => ({ kind: 'video', ...picture });
const empty = () => ({ kept: [], bytes: 0, complete: false });

/**
 * This computer in the iPhone's own Screen Mirroring list, for as long as somebody shows an iPhone here. One receiver serves the session and the Mirroring page: an iPhone is let in by the name
 * the person gave it, only while its screen was asked for, and every place that shows it gets the same video.
 * shortcut: two iPhones with the same name share one place, because the name is all both sides know; the person renames one.
 */
export function createAirplayReceiver({ identity = receiverIdentity, serve = serveAirplay, announce = announceServices, watchName = watchReceiverName, lingerMs = LINGER_MS } = {}) {
  let me = identity();
  /** @type {Map<string, Line>} */
  const lines = new Map();
  /** @type {{ server: net.Server, stop: () => void } | undefined} */
  let open;

  /** @param {{ name: string }} phone @param {() => void} leave */
  function admit({ name }, leave) {
    const line = lines.get(tidy(name));
    if (!line) return undefined;
    const before = line.leave;
    line.leave = leave;
    before?.();
    Object.assign(line, empty(), { size: undefined });
    for (const viewer of line.viewers) viewer.onOpen();
    const mine = () => line.leave === leave;
    const tell = (/** @type {any} */ frame) => { for (const viewer of line.viewers) viewer.onFrame(frame); };
    return {
      onSize(/** @type {{ width: number, height: number }} */ size) { if (mine()) { line.size = size; tell({ kind: 'meta', ...size }); } },
      onPicture(/** @type {Picture} */ picture) {
        if (!mine()) return;
        if (picture.key) Object.assign(line, empty(), { complete: true });
        if (line.complete) { line.kept.push(picture); line.bytes += picture.data.length; }
        if (line.bytes > MAX_KEPT) Object.assign(line, empty());
        tell(frameOf(picture));
      },
      onEnd() { if (!mine()) return; Object.assign(line, empty(), { leave: undefined, size: undefined }); for (const viewer of [...line.viewers]) viewer.onEnd(); },
    };
  }

  function offer() {
    if (open) return;
    const server = net.createServer(socket => { const { leave } = serve({ socket, identity: me, admit: phone => admit(phone, () => leave()) }); });
    /** @type {{ stop: () => void } | undefined} */
    let told;
    /** @type {{ stop: () => void } | undefined} */
    let named;
    const mine = open = { server, stop() { named?.stop(); told?.stop(); server.close(); if (open === mine) open = undefined; } };
    server.on('error', () => mine.stop());
    // Every address of this computer: the one of the Wi-Fi may change while the phone is shown.
    server.listen(0, '0.0.0.0', () => {
      if (open === mine) named = watchName({ mac: me.mac, onName: name => {
        const changed = me.name !== name;
        me = { ...me, name };
        told?.stop();
        told = announce({ services: Object.values(servicesOf(me)), host: `mobile-runner-${me.mac.replaceAll(':', '').toLowerCase()}`, port: /** @type {net.AddressInfo} */ (server.address()).port });
        if (changed) for (const line of lines.values()) for (const viewer of line.viewers) viewer.onName?.();
      } });
    });
    server.unref();
  }

  /** @param {string} name @param {Line} line */
  function forget(name, line) {
    clearTimeout(line.timer);
    if (lines.get(name) === line) lines.delete(name);
    line.leave?.();
    if (!lines.size) open?.stop();
  }

  return {
    /** The name the person picks on the iPhone. */
    get name() { return me.name; },
    /** Shows the iPhone of this name from the moment it connects, now or later; one already connected is shown at once. @param {string} phone @param {Viewer} viewer @returns {{ stop: () => void }} */
    watch(phone, viewer) {
      const name = tidy(phone);
      const line = lines.get(name) ?? /** @type {Line} */ ({ viewers: new Set(), ...empty() });
      lines.set(name, line);
      clearTimeout(line.timer);
      offer();
      // Too much came since the last complete picture: this one cannot be shown from the middle.
      if (line.leave && line.size && !line.complete) line.leave();
      line.viewers.add(viewer);
      if (line.leave) {
        viewer.onOpen();
        if (line.size) viewer.onFrame({ kind: 'meta', ...line.size });
        for (const [at, picture] of line.kept.entries()) viewer.onFrame({ ...frameOf(picture), ...(at < line.kept.length - 1 ? { past: true } : {}) });
      }
      return { stop() {
        if (!line.viewers.delete(viewer) || line.viewers.size) return;
        line.timer = setTimeout(() => forget(name, line), lingerMs);
        line.timer.unref?.();
      } };
    },
    stop() { for (const [name, line] of [...lines]) forget(name, line); },
  };
}
