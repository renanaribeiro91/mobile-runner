import { MAGIC } from './plist.constants.mjs';

export function decodeBinary(buffer) {
  if (buffer.length < 40 || buffer.toString('latin1', 0, 8) !== MAGIC) throw new Error('PLIST_INVALID');
  const trailer = buffer.length - 32;
  const offsetSize = buffer[trailer + 6], refSize = buffer[trailer + 7];
  const count = Number(buffer.readBigUInt64BE(trailer + 8)), top = Number(buffer.readBigUInt64BE(trailer + 16)), table = Number(buffer.readBigUInt64BE(trailer + 24));
  const uint = (at, size) => { let value = 0; for (let i = 0; i < size; i++) value = value * 256 + buffer[at + i]; return value; };
  const offsetOf = index => uint(table + index * offsetSize, offsetSize);
  function lengthAt(at, nibble) {
    if (nibble !== 15) return { length: nibble, start: at + 1 };
    const size = 1 << (buffer[at + 1] & 15);
    return { length: uint(at + 2, size), start: at + 2 + size };
  }
  function read(index, depth = 0) {
    if (index >= count || depth > 64) throw new Error('PLIST_INVALID');
    const at = offsetOf(index), marker = buffer[at], type = marker >> 4, nibble = marker & 15;
    if (marker === 0x08) return false;
    if (marker === 0x09) return true;
    if (marker === 0x00) return null;
    // An id that does not fit a number comes whole, as a bigint.
    if (type === 1) { const value = uint(at + 1, 1 << nibble); return Number.isSafeInteger(value) ? value : BigInt(`0x${buffer.toString('hex', at + 1, at + 1 + (1 << nibble))}`); }
    if (type === 2) return nibble === 3 ? buffer.readDoubleBE(at + 1) : buffer.readFloatBE(at + 1);
    if (type === 4) { const { length, start } = lengthAt(at, nibble); return Buffer.from(buffer.subarray(start, start + length)); }
    if (type === 5) { const { length, start } = lengthAt(at, nibble); return buffer.toString('latin1', start, start + length); }
    if (type === 6) { const { length, start } = lengthAt(at, nibble); return Buffer.from(buffer.subarray(start, start + length * 2)).swap16().toString('utf16le'); }
    if (type === 10) { const { length, start } = lengthAt(at, nibble); return Array.from({ length }, (_, i) => read(uint(start + i * refSize, refSize), depth + 1)); }
    if (type === 13) {
      const { length, start } = lengthAt(at, nibble), result = {};
      for (let i = 0; i < length; i++) result[read(uint(start + i * refSize, refSize), depth + 1)] = read(uint(start + (length + i) * refSize, refSize), depth + 1);
      return result;
    }
    throw new Error('PLIST_INVALID');
  }
  return read(top);
}

export function encodeBinary(root) {
  const objects = [];
  const add = value => {
    const index = objects.length;
    objects.push(null);
    if (Array.isArray(value)) objects[index] = { type: 'array', refs: value.map(add) };
    else if (Buffer.isBuffer(value)) objects[index] = { type: 'data', value };
    else if (value && typeof value === 'object') { const keys = Object.keys(value); objects[index] = { type: 'dict', keys: keys.map(add), values: keys.map(key => add(value[key])) }; }
    else objects[index] = { type: typeof value, value };
    return index;
  };
  add(root);
  const REF = 4;
  const head = (type, length) => {
    if (length < 15) return Buffer.from([(type << 4) | length]);
    const bytes = Buffer.from([(type << 4) | 15, 0x12, 0, 0, 0, 0]);
    bytes.writeUInt32BE(length, 2);
    return bytes;
  };
  const refs = list => Buffer.concat(list.map(ref => { const out = Buffer.alloc(REF); out.writeUInt32BE(ref); return out; }));
  const chunks = [Buffer.from(MAGIC, 'latin1')], offsets = [];
  let size = 8;
  for (const object of objects) {
    offsets.push(size);
    let bytes;
    if (object.type === 'array') bytes = Buffer.concat([head(10, object.refs.length), refs(object.refs)]);
    else if (object.type === 'dict') bytes = Buffer.concat([head(13, object.keys.length), refs(object.keys), refs(object.values)]);
    else if (object.type === 'data') bytes = Buffer.concat([head(4, object.value.length), object.value]);
    else if (object.type === 'string') bytes = /^[\x00-\x7f]*$/.test(object.value) ? Buffer.concat([head(5, object.value.length), Buffer.from(object.value, 'latin1')])
      : Buffer.concat([head(6, object.value.length), Buffer.from(object.value, 'utf16le').swap16()]);
    else if (object.type === 'boolean') bytes = Buffer.from([object.value ? 0x09 : 0x08]);
    else if (object.type === 'number' && Number.isInteger(object.value)) {
      const small = object.value >= 0 && object.value < 2 ** 31;
      bytes = Buffer.alloc(small ? 5 : 9); bytes[0] = small ? 0x12 : 0x13;
      small ? bytes.writeUInt32BE(object.value, 1) : bytes.writeBigInt64BE(BigInt(object.value), 1);
    }
    else if (object.type === 'number') { bytes = Buffer.alloc(9); bytes[0] = 0x23; bytes.writeDoubleBE(object.value, 1); }
    else bytes = Buffer.from([0x00]);
    chunks.push(bytes);
    size += bytes.length;
  }
  const table = Buffer.concat(offsets.map(offset => { const out = Buffer.alloc(4); out.writeUInt32BE(offset); return out; }));
  const trailer = Buffer.alloc(32);
  trailer[6] = 4; trailer[7] = REF;
  trailer.writeBigUInt64BE(BigInt(objects.length), 8); trailer.writeBigUInt64BE(0n, 16); trailer.writeBigUInt64BE(BigInt(size), 24);
  return Buffer.concat([...chunks, table, trailer]);
}

const xmlEscape = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const xmlUnescape = text => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

export function encodeXml(value) {
  const node = item => {
    if (Array.isArray(item)) return `<array>${item.map(node).join('')}</array>`;
    if (Buffer.isBuffer(item)) return `<data>${item.toString('base64')}</data>`;
    if (item && typeof item === 'object') return `<dict>${Object.entries(item).map(([key, entry]) => `<key>${xmlEscape(key)}</key>${node(entry)}`).join('')}</dict>`;
    if (typeof item === 'boolean') return item ? '<true/>' : '<false/>';
    if (typeof item === 'number') return Number.isInteger(item) ? `<integer>${item}</integer>` : `<real>${item}</real>`;
    return `<string>${xmlEscape(String(item))}</string>`;
  };
  return `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0">${node(value)}</plist>`;
}

export function decodeXml(text) {
  const token = /<(\/?)([a-zA-Z]+)(\/?)>|([^<]+)/g;
  const body = text.slice(text.indexOf('<plist'));
  const stack = [];
  let root, key = null;
  const put = value => {
    const parent = stack.at(-1);
    if (!parent) root = value;
    else if (Array.isArray(parent)) parent.push(value);
    else { parent[key] = value; key = null; }
  };
  let pending = null;
  for (const match of body.matchAll(token)) {
    const [, closing, name, selfClosing, content] = match;
    if (content !== undefined) { if (pending) pending.text += content; continue; }
    if (closing) {
      if (name === 'dict' || name === 'array') stack.pop();
      else if (pending) {
        const raw = xmlUnescape(pending.text);
        const value = { key: raw, string: raw, data: Buffer.from(raw.replace(/\s+/g, ''), 'base64'), integer: Number(raw), real: Number(raw) }[pending.name];
        if (pending.name === 'key') key = raw; else put(value);
        pending = null;
      }
    } else if (name === 'dict' || name === 'array') { const container = name === 'dict' ? {} : []; put(container); stack.push(container); }
    else if (name === 'true' || name === 'false') put(name === 'true');
    else if (!selfClosing && ['key', 'string', 'data', 'integer', 'real'].includes(name)) pending = { name, text: '' };
    else if (selfClosing && name === 'string') put('');
  }
  return root;
}
