// @ts-check
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';
import { handleMessage } from './message-handler.mjs';
import { callRunner } from '../../runner-connection/runner-caller.mjs';

/** The path every version of the Runner serves its MCP from. */
const ENTRY = new URL('../../../../mcp.mjs', import.meta.url).href;

/** The runtime folder this module was loaded from (`<dataDir>/runtime/<name>/src/mcp.mjs`), or null when it runs from elsewhere. */
function runtimeOf(/** @type {string} */ self, /** @type {string} */ root) {
  const relative = path.relative(path.join(root, 'runtime'), fileURLToPath(self));
  return relative.startsWith('..') || path.isAbsolute(relative) ? null : relative.split(path.sep)[0];
}
/**
 * Serves MCP over stdio, one JSON-RPC message per line. An agent keeps its MCP process for days while the Runner updates under it: before each message the server looks at the runtime
 * the launcher now serves and, when it changed, takes that version's handler and tells the agent its tools changed.
 */
export async function serveMcp({ input = process.stdin, output = process.stdout, call = callRunner, root = dataDir, self = ENTRY } = {}) {
  const { version } = JSON.parse(await readFile(new URL('../package.json', self), 'utf8'));
  let loaded = runtimeOf(self, root);
  let active = { handle: handleMessage, call, version };
  const current = async () => {
    if (!loaded) return active;
    const marker = (await readFile(path.join(root, 'bin', 'mcp-runtime'), 'utf8').catch(() => '')).trim();
    if (!marker || marker === loaded) return active;
    try {
      const folder = path.join(root, 'runtime', marker);
      const next = await import(pathToFileURL(path.join(folder, 'src', 'mcp.mjs')).href);
      const fresh = JSON.parse(await readFile(path.join(folder, 'package.json'), 'utf8')).version;
      active = { handle: next.handleMessage, call: call === callRunner ? next.callRunner : call, version: fresh };
      loaded = marker;
      output.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' }) + '\n');
    } catch { /* a runtime still being written stays for the next message */ }
    return active;
  };
  const pending = new Set();
  /** @type {import('../../tools/catalog/tool.d.mts').Connection} */
  const connection = {};
  const lines = readline.createInterface({ input });
  lines.on('line', line => {
    if (!line.trim()) return;
    const work = (async () => {
      let message;
      try { message = JSON.parse(line); } catch { output.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON inválido.' } }) + '\n'); return; }
      const { handle, call: caller, version: serving } = await current();
      const response = await handle(message, caller, serving, connection);
      if (response) output.write(JSON.stringify(response) + '\n');
    })().finally(() => pending.delete(work));
    pending.add(work);
  });
  await new Promise(resolve => lines.once('close', resolve));
  await Promise.all(pending);
}
