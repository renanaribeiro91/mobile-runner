import path from 'node:path';
import { CI_NODE, VERSION, CI_FILES } from './discover-node-version.constants.mjs';

/**
 * Node version some file of the project declares besides the contract, .nvmrc and engines.node:
 * .tool-versions, volta, then the project's own CI/Docker image. `read(path)` takes a repository-relative path
 * and returns the text or null; `files` are the repository's file paths (to find the workflows).
 */
export async function discoverNodeVersion(read, { packageRoot = '.', files = [] } = {}) {
  const inRoot = name => path.posix.join(packageRoot, name);
  const tool = /^\s*node(?:js)?\s+v?(\d+(?:\.\d+){0,2})\s*$/m.exec(await read(inRoot('.tool-versions')) ?? '');
  if (tool) return { version: tool[1], source: '.tool-versions' };
  try {
    const volta = VERSION.exec(JSON.parse(await read(inRoot('package.json')) ?? '{}').volta?.node ?? '');
    if (volta) return { version: volta[1], source: 'package.json (volta.node)' };
  } catch { /* package.json is validated elsewhere */ }
  const workflows = files.filter(name => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(name)).sort().slice(0, 16);
  for (const name of [...CI_FILES, ...workflows]) {
    const found = CI_NODE.exec(await read(name) ?? '');
    if (found) return { version: found[1] ?? found[2], source: name };
  }
  return null;
}
