import { readFile, mkdir, open, unlink } from 'node:fs/promises';
import { rename } from '../../../../shared/files/content/raw-fs.mjs';
import { randomUUID } from 'node:crypto';
import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { ownedPath } from '../../../../shared/files/paths/owned-paths.mjs';
import { withFileLock } from '../../../../shared/files/locks/toolchain-locks.mjs';
import { createWorkQueue } from '../../../../shared/process/execution/child/work-queue.mjs';
import { envKey } from './cli-secrets.mjs';
import { securityKeychain } from './security-keychain.mjs';
import { keychainCipher, safeStorageCipher } from './secret-ciphers.mjs';

export function createSecretStore({ root, safeStorage, platform = process.platform, keychain = securityKeychain }) {
  const cipher = platform === 'darwin' ? keychainCipher(keychain) : safeStorageCipher(safeStorage, platform);
  const { run: locked } = createWorkQueue();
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
