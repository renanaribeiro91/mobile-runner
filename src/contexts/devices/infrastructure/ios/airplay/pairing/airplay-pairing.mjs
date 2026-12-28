// @ts-check
import { createCipheriv, createHash, createPublicKey, diffieHellman, generateKeyPairSync, sign, verify } from 'node:crypto';

/** A raw 32-byte public key of each kind in SPKI is this and the key. */
const SPKI = { x25519: Buffer.from('302a300506032b656e032100', 'hex'), ed25519: Buffer.from('302a300506032b6570032100', 'hex') };
const publicFrom = (/** @type {keyof typeof SPKI} */ kind, /** @type {Buffer} */ raw) => createPublicKey({ key: Buffer.concat([SPKI[kind], raw]), format: 'der', type: 'spki' });
const sealed = (/** @type {string} */ salt, /** @type {Buffer} */ secret) => createHash('sha512').update(salt).update(secret).digest().subarray(0, 16);

/**
 * The agreement of keys between the iPhone and this receiver, with no code typed: each side proves who it is over a secret only the two know.
 * @param {import('node:crypto').KeyObject} privateKey
 */
export function createPairing(privateKey) {
  /** @type {{ secret: Buffer, mine: Buffer, theirs: Buffer, signer: Buffer } | undefined} */
  let shared;
  const cipher = (/** @type {Buffer} */ secret) => createCipheriv('aes-128-ctr', sealed('Pair-Verify-AES-Key', secret), sealed('Pair-Verify-AES-IV', secret));
  return {
    /** The secret of this connection, once the iPhone has agreed on it. */
    get secret() { return shared?.secret; },
    /** @param {Buffer} body @returns {Buffer | undefined} what to answer; nothing when the iPhone's proof does not hold */
    verify(body) {
      if (body.length === 68 && body[0] === 1) {
        const theirs = Buffer.from(body.subarray(4, 36)), signer = Buffer.from(body.subarray(36, 68));
        const keys = generateKeyPairSync('x25519');
        const mine = keys.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
        const secret = diffieHellman({ privateKey: keys.privateKey, publicKey: publicFrom('x25519', theirs) });
        shared = { secret, mine, theirs, signer };
        return Buffer.concat([mine, cipher(secret).update(sign(null, Buffer.concat([mine, theirs]), privateKey))]);
      }
      if (body.length !== 68 || body[0] !== 0 || !shared) return undefined;
      const { secret, mine, theirs, signer } = shared;
      const opened = cipher(secret);
      // The first 64 bytes of the keystream sealed this side's proof.
      opened.update(Buffer.alloc(64));
      return verify(null, Buffer.concat([theirs, mine]), publicFrom('ed25519', signer), opened.update(body.subarray(4))) ? Buffer.alloc(0) : undefined;
    },
  };
}
