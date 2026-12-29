// @ts-check
import { ADDRESS, ANSWER, FLUSH, HOST_SECONDS, IN, POINTER, PLACE, TEXT } from './mdns.constants.mjs';

/** A name as an mDNS packet writes it, which may point to one written before. @param {Buffer} packet @param {number} start @returns {{ parts: string[], end: number }} */
export function readName(packet, start) {
  const parts = [];
  let at = start, end = 0;
  for (let steps = 0; steps < 64; steps++) {
    const size = packet.readUInt8(at);
    if (size >= 0xc0) { end ||= at + 2; at = packet.readUInt16BE(at) & 0x3fff; continue; }
    if (!size) return { parts, end: end || at + 1 };
    parts.push(packet.toString('utf8', at + 1, at + 1 + size));
    at += size + 1;
  }
  throw new RangeError('name');
}

/** @typedef {{ type: string, instance: string, text: Record<string, string> }} Service */

const local = (/** @type {string[]} */ ...parts) => Buffer.concat([...[...parts, 'local'].map(part => { const text = Buffer.from(part); return Buffer.concat([Buffer.from([text.length]), text]); }), Buffer.from([0])]);
/** @param {Buffer} name @param {number} type @param {number} kind @param {number} seconds @param {Buffer} data */
function record(name, type, kind, seconds, data) {
  const fixed = Buffer.alloc(10);
  fixed.writeUInt16BE(type, 0); fixed.writeUInt16BE(kind, 2); fixed.writeUInt32BE(seconds, 4); fixed.writeUInt16BE(data.length, 8);
  return Buffer.concat([name, fixed, data]);
}

/** What a service says of itself, as the network carries it. @param {Record<string, string>} text */
export const said = text => Buffer.concat(Object.entries(text).map(([key, value]) => { const line = Buffer.from(`${key}=${value}`); return Buffer.concat([Buffer.from([line.length]), line]); }));

/** What this computer offers on the local network, in one packet: each service, where it is and what it says of itself. `seconds` 0 takes it back. @param {{ services: Service[], host: string, address: string, port: number, seconds?: number }} offer */
export function announcement({ services, host, address, port, seconds = HOST_SECONDS }) {
  const target = local(host);
  const place = Buffer.concat([Buffer.alloc(4), Buffer.from([port >> 8, port & 255]), target]);
  const records = [record(target, ADDRESS, IN | FLUSH, seconds, Buffer.from(address.split('.').map(Number)))];
  for (const { type, instance, text } of services) {
    const kind = type.split('.'), name = local(instance, ...kind);
    records.push(record(local(...kind), POINTER, IN, seconds, name), record(name, PLACE, IN | FLUSH, seconds, place), record(name, TEXT, IN | FLUSH, seconds, said(text)));
  }
  const head = Buffer.alloc(12);
  head.writeUInt16BE(ANSWER, 2); head.writeUInt16BE(records.length, 6);
  return Buffer.concat([head, ...records]);
}

/** One question for each service of the local network; whoever has it may answer straight to the asker. @param {string[]} services such as `_airplay` */
export const question = services => Buffer.concat([Buffer.from([0, 0, 0, 0, 0, services.length, 0, 0, 0, 0, 0, 0]), ...services.flatMap(service => [local(service, '_tcp'), Buffer.from([0, POINTER, 0x80, 1])])]);

/** Every record of an answer: whose it is, for how long (0 is a goodbye) and its data. @param {Buffer} packet @returns {{ parts: string[], type: number, seconds: number, data: Buffer }[]} */
export function recordsIn(packet) {
  const records = [];
  try {
    let at = 12;
    for (let left = packet.readUInt16BE(4); left > 0; left--) at = readName(packet, at).end + 4;
    for (let left = packet.readUInt16BE(6) + packet.readUInt16BE(8) + packet.readUInt16BE(10); left > 0; left--) {
      const { parts, end } = readName(packet, at);
      const next = end + 10 + packet.readUInt16BE(end + 8);
      records.push({ parts, type: packet.readUInt16BE(end), seconds: packet.readUInt32BE(end + 4), data: packet.subarray(end + 10, next) });
      at = next;
    }
  } catch { /* cut or foreign packet: what was read before still counts */ }
  return records;
}

/** The names a question asks for; none when the packet is not a question. @param {Buffer} packet @returns {string[]} */
export function askedIn(packet) {
  const names = [];
  try {
    if (packet.readUInt16BE(2) & 0x8000) return [];
    let at = 12;
    for (let left = packet.readUInt16BE(4); left > 0; left--) { const { parts, end } = readName(packet, at); names.push(parts.join('.').toLowerCase()); at = end + 4; }
  } catch { /* cut or foreign packet: what was read before still counts */ }
  return names;
}
