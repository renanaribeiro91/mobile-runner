import { STAGE_SOURCE } from '../../../shared/domain/sessions/stage.mjs';
import { readFile, mkdir, open, unlink } from 'node:fs/promises';
import { rename } from '../../../shared/files/raw-fs.mjs';
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { exec } from '../../../shared/process/execution/child.mjs';
import { RunnerError, requireCondition } from '../../../shared/domain/errors/errors.mjs';
import { ownedPath } from '../../../shared/files/owned-paths.mjs';
import { withFileLock } from '../../../shared/files/toolchain-locks.mjs';

function envKey(scope, key) {
  requireCondition(typeof scope === 'string' && new RegExp(`^[a-z0-9][a-z0-9._-]*\\/${STAGE_SOURCE}$`).test(scope), 'CONFIG_INVALID');
  requireCondition(typeof key === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(key), 'CONFIG_INVALID');
  return `MR_SECRET_${scope.replace(/[^A-Za-z0-9]/g, '_').toUpperCase()}_${key.toUpperCase()}`;
}

// Values come from the environment of the process. Callers must not return values to renderer.
export async function resolveCliSecrets(scope, keys, { env = process.env } = {}) {
  requireCondition(Array.isArray(keys) && new Set(keys).size === keys.length, 'CONFIG_INVALID');
  const result = Object.create(null);
  for (const key of keys) {
    const qualified = envKey(scope, key);
    const value = env[qualified];
    if (typeof value === 'string' && value.length) result[key] = value;
  }
  return result;
}

const KEYCHAIN = { service: 'mobile-runner.vault', account: 'mobile-runner' };

/**
 * The vault key on macOS: a generic Keychain item created and read by Apple's own /usr/bin/security, whose signature never
 * changes, so reinstalling or updating the app (a new signing identity) keeps reading what was stored. Electron's
 * safeStorage ties its key to the app's signature and loses it at every reinstall.
 */
export function createSecurityKeychain({ run = exec } = {}) {
  async function get() {
    try { return (await run('/usr/bin/security', ['find-generic-password', '-s', KEYCHAIN.service, '-a', KEYCHAIN.account, '-w'], { timeout: 20000 })).stdout.trim() || null; }
    catch (error) { if (error.code === 44) return null; throw new RunnerError('SECRET_STORAGE_UNAVAILABLE'); }
  }
  /** The command goes by standard input: as an argument, the key would show to any program that lists the processes. */
  async function set(/** @type {string} */ value) {
    requireCondition(/^[A-Za-z0-9+/=]+$/.test(value), 'SECRET_STORAGE_UNAVAILABLE');
    const running = run('/usr/bin/security', ['-i'], { timeout: 20000 });
    running.child?.stdin?.on('error', () => {});
    running.child?.stdin?.end(`add-generic-password -s ${KEYCHAIN.service} -a ${KEYCHAIN.account} -w ${value} -U\n`);
    await running.catch(() => {});
    // `security -i` ends well even when the command fails: only reading the key back proves it was kept.
    if (await get() !== value) throw new RunnerError('SECRET_STORAGE_UNAVAILABLE');
  }
  return { get, set };
}

export const securityKeychain = createSecurityKeychain();

const MAGIC = Buffer.from('MRV1');
/** AES-256-GCM with a Keychain-held key: MRV1 | iv(12) | tag(16) | ciphertext. Anything else (a safeStorage file, garbage) fails to decrypt. */
function keychainCipher(keychain) {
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
function safeStorageCipher(safeStorage, platform) {
  return {
    available() { requireCondition(safeStorage.isEncryptionAvailable() && !(platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text'), 'SECRET_STORAGE_UNAVAILABLE'); },
    encrypt: async text => safeStorage.encryptString(text),
    decrypt: async data => safeStorage.decryptString(data),
  };
}

export function createSecretStore({ root, safeStorage, platform = process.platform, keychain = securityKeychain }) {
  const cipher = platform === 'darwin' ? keychainCipher(keychain) : safeStorageCipher(safeStorage, platform);
  let queue = Promise.resolve();
  let unreadable = false;
  async function read() {
    let ciphertext;
    try { ciphertext = await readFile(await ownedPath(root, 'secrets.bin', { existing: true })); }
    catch (error) { if (error.code === 'ENOENT') return {}; throw error; }
    await available();
    // Another installation of the app (a different signing identity) cannot open what it stored: this one starts empty
    // and the next write keeps the old file aside instead of failing every plan.
    let values;
    try { values = JSON.parse(await cipher.decrypt(ciphertext)); unreadable = false; }
    catch { unreadable = true; return {}; }
    requireCondition(values && typeof values === 'object' && !Array.isArray(values), 'SECRET_STORAGE_UNAVAILABLE');
    return values;
  }
  const available = () => cipher.available();
  function locked(action) {
    const operation = queue.then(action);
    queue = operation.catch(() => {});
    return operation;
  }
  return {
    set(scope, key, value) {
      envKey(scope, key);
      requireCondition(typeof value === 'string' && value.length > 0, 'CONFIG_INVALID');
      return locked(async () => {
        await available(); await mkdir(root, { recursive: true, mode: 0o700 });
        return withFileLock(await ownedPath(root, 'secrets.lock'), async () => {
          const values = await read();
          if (unreadable) { await rename(await ownedPath(root, 'secrets.bin'), await ownedPath(root, 'secrets.bin.unreadable')); unreadable = false; }
          values[scope] = { ...(Object.hasOwn(values, scope) ? values[scope] : {}), [key]: value };
          const output = await cipher.encrypt(JSON.stringify(values));
          const filename = await ownedPath(root, 'secrets.bin');
          const temp = await ownedPath(root, `secrets-${randomUUID()}.tmp`);
          try {
            const file = await open(temp, 'wx', 0o600);
            try { await file.writeFile(output); await file.sync(); } finally { await file.close(); }
            await rename(temp, filename);
          } finally { await unlink(temp).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
        });
      });
    },
    get(scope, key) {
      envKey(scope, key);
      return locked(async () => { const values = await read(); return Object.hasOwn(values, scope) && Object.hasOwn(values[scope], key) ? values[scope][key] : undefined; });
    },
    status(scope) {
      envKey(scope, 'KEY');
      return locked(async () => { const values = await read(); return Object.hasOwn(values, scope) ? Object.keys(values[scope]) : []; });
    },
  };
}

export async function cliSecretStatus(scope, keys, options) {
  const values = await resolveCliSecrets(scope, keys, options);
  return Object.fromEntries(keys.map(key => [key, Object.hasOwn(values, key)]));
}
