import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { MAX_LOCAL_BYTES } from './checked-files.constants.mjs';

export const blockedName = name => name.startsWith('.') || /^(?:node_modules|secrets?|credentials?|private|passwords?|tokens?|api[._-]?keys?|service[._-]?accounts?|id_(?:rsa|ed25519|ecdsa))(?:[._-]|$)/i.test(name) || /^(?:google-services\.json|googleservice-info\.plist|app-values\.local\.yml|gradle\.properties)$/i.test(name) || /\.(?:pem|p12|keystore|jks|key|pfx|p8|mobileprovision)$/i.test(name);
export const unchanged = (a, b) => ['dev', 'ino', 'mode', 'nlink', 'size', 'mtimeNs', 'ctimeNs'].every(key => a[key] === b[key]);

export async function checkedEntry(location, directory) {
  const before = await lstat(location, { bigint: true });
  requireCondition(!before.isSymbolicLink() && (directory ? before.isDirectory() : before.isFile() && before.nlink === 1n), 'PATH_ESCAPE');
  requireCondition(await realpath(location) === location, 'PATH_ESCAPE');
  return before;
}

export async function checkedFile(location) {
  const before = await checkedEntry(location, false);
  requireCondition(before.size <= BigInt(MAX_LOCAL_BYTES), 'PATH_ESCAPE');
  const handle = await open(location, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    requireCondition(unchanged(before, await handle.stat({ bigint: true })), 'PREFLIGHT_STALE');
    const bytes = await handle.readFile();
    requireCondition(unchanged(before, await handle.stat({ bigint: true })) && unchanged(before, await lstat(location, { bigint: true })) && bytes.length === Number(before.size), 'PREFLIGHT_STALE');
    requireCondition(await realpath(location) === location, 'PREFLIGHT_STALE');
    return { bytes, mode: Number(before.mode & 0o777n) };
  } finally { await handle.close(); }
}

export async function optionalFile(location) {
  try { return (await checkedFile(location)).bytes; }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}
