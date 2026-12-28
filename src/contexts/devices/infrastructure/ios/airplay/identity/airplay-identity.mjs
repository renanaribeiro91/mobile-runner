// @ts-check
import { createHash, createPrivateKey, createPublicKey } from 'node:crypto';
import os from 'node:os';
import { DISPLAY, DISPLAY_ID, FEATURES, FPS, MODEL, NAME_BYTES, PRODUCT, PRODUCT_ID, VERSION } from './airplay-identity.constants.mjs';

/** An Ed25519 private key in PKCS #8 is this and its 32 bytes. */
const PKCS8 = Buffer.from('302e020100300506032b657004220420', 'hex');
const digest = (/** @type {string} */ text) => createHash('sha256').update(text).digest();

/** The name shown in the iPhone's list: the product and this computer, so two people on one Wi-Fi tell theirs apart. @param {string} hostname */
export function receiverName(hostname) {
  let name = `${PRODUCT} (${hostname.replace(/\.(local|lan|home)$/i, '').replaceAll('.', '-')})`;
  while (Buffer.byteLength(name) > NAME_BYTES) name = `${[...name].slice(0, -2).join('')})`;
  return name;
}

/** @typedef {{ name: string, mac: string, privateKey: import('node:crypto').KeyObject, publicKey: Buffer }} Identity */

/** Who this receiver is, the same every time on one computer: the iPhone lists it once. @returns {Identity} */
export function receiverIdentity({ hostname = os.hostname(), user = os.userInfo().username } = {}) {
  const id = digest(`${PRODUCT}\n${hostname}\n${user}`);
  // An address of our own making, marked as such.
  const mac = [(id[0] & 0xfc) | 2, ...id.subarray(1, 6)].map(byte => byte.toString(16).padStart(2, '0').toUpperCase()).join(':');
  const privateKey = createPrivateKey({ key: Buffer.concat([PKCS8, digest(`key\n${mac}`)]), format: 'der', type: 'pkcs8' });
  const publicKey = createPublicKey(privateKey).export({ format: 'der', type: 'spki' }).subarray(-32);
  return { name: receiverName(hostname), mac, privateKey, publicKey };
}

const features = `0x${FEATURES.toString(16).toUpperCase()},0x0`;
/** What each service says of itself on the network. @param {Identity} identity */
export const servicesOf = ({ name, mac, publicKey }) => ({
  airplay: { type: '_airplay._tcp', instance: name, text: { deviceid: mac, features, pw: 'false', flags: '0x4', model: MODEL, pk: publicKey.toString('hex'), pi: PRODUCT_ID, srcvers: VERSION, vv: '2' } },
  raop: { type: '_raop._tcp', instance: `${mac.replaceAll(':', '')}@${name}`, text: { ch: '2', cn: '0,1,2,3', da: 'true', et: '0,3,5', vv: '2', ft: features, am: MODEL, md: '0,1,2', rhd: '5.6.0.0', pw: 'false', sf: '0x4', sr: '44100', ss: '16', sv: 'false', tp: 'UDP', txtvers: '1', vs: VERSION, vn: '65537', pk: publicKey.toString('hex') } },
});

/** The answer to the iPhone's question about this receiver. @param {Identity} identity */
export const receiverInfo = ({ name, mac, publicKey }) => ({
  deviceID: mac, macAddress: mac, pk: publicKey, features: FEATURES, name, pi: PRODUCT_ID, vv: 2, statusFlags: 68, keepAliveLowPower: true, sourceVersion: VERSION, keepAliveSendStatsAsBody: true, model: MODEL, initialVolume: 0,
  audioLatencies: [100, 101].map(type => ({ type, inputLatencyMicros: 0, audioType: 'default', outputLatencyMicros: false })),
  audioFormats: [100, 101].map(type => ({ type, audioInputFormats: 0x3fffffc, audioOutputFormats: 0x3fffffc })),
  displays: [{ uuid: DISPLAY_ID, widthPhysical: 0, heightPhysical: 0, width: DISPLAY, height: DISPLAY, widthPixels: DISPLAY, heightPixels: DISPLAY, rotation: false, refreshRate: 1 / FPS, maxFPS: FPS, overscanned: false, features: 14 }],
});
