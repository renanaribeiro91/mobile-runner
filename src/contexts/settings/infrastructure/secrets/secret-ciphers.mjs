import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { MAGIC } from './secrets.constants.mjs';

/** AES-256-GCM with a Keychain-held key: MRV1 | iv(12) | tag(16) | ciphertext. Anything else (a safeStorage file, garbage) fails to decrypt. */
export function keychainCipher(keychain) {
  let key = null;
  async function load(create) {
    if (key) return key;
    let stored = await keychain.get();
    if (!stored && create) { stored = randomBytes(32).toString('base64'); await keychain.set(stored); }
    if (!stored) return null;
    key = Buffer.from(stored, 'base64');
    requireCondition(key.length === 32, 'SECRET_STORAGE_UNAVAILABLE');
    return key;
  }
  return {
    async available() { await load(false); },
    async encrypt(text) {
      const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', await load(true), iv);
      const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
      return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), body]);
    },
    async decrypt(data) {
      const buffer = Buffer.from(data);
      if (buffer.length < 32 || !buffer.subarray(0, 4).equals(MAGIC)) throw new Error('not a vault file');
      const bound = await load(false);
      if (!bound) throw new Error('no key');
      const decipher = createDecipheriv('aes-256-gcm', bound, buffer.subarray(4, 16));
      decipher.setAuthTag(buffer.subarray(16, 32));
      return Buffer.concat([decipher.update(buffer.subarray(32)), decipher.final()]).toString('utf8');
    },
  };
}

/** Windows and Linux keep Electron's own storage. */
export function safeStorageCipher(safeStorage, platform) {
  return {
    available() { requireCondition(safeStorage.isEncryptionAvailable() && !(platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text'), 'SECRET_STORAGE_UNAVAILABLE'); },
    encrypt: async text => safeStorage.encryptString(text),
    decrypt: async data => safeStorage.decryptString(data),
  };
}
