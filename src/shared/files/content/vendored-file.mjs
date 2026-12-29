// @ts-check
import { fileURLToPath } from 'node:url';
import { fileHash } from './file-hash.mjs';

/** A file that comes with the Runner and that another program opens: the unpacked copy in a packaged app, since only the Runner reads its archive. Refused when it is not the pinned one. @param {string} name @param {URL} directory @param {string} sha256 */
export async function vendoredFile(name, directory, sha256) {
  const file = fileURLToPath(new URL(name, directory)).replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked');
  const found = await fileHash(file);
  if (found !== sha256) throw new Error(`o arquivo embutido ${name} não confere com o SHA-256 fixado (${found.slice(0, 12)})`);
  return file;
}
