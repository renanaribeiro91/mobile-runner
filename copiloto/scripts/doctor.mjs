import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { dataDirOf, runnerConfig, runnerOpen } from './lib.mjs';

const exec = promisify(execFile);
const read = async (file, fallback = null) => { try { return JSON.parse(await readFile(file, 'utf8')); } catch { return fallback; } };

/** Runner open, MCP connected to Claude, plugin version equal to the Runner's. Each check says what to do when it fails. */
export async function diagnosticar({ dataDir = dataDirOf(), config = runnerConfig(), manifest, run = (file, args) => exec(file, args, { timeout: 20000, shell: false }), aberto = runnerOpen } = {}) {
  const checks = [];
  checks.push(await aberto(dataDir) ? { ok: true, texto: 'Mobile Runner aberto.' } : { ok: false, texto: 'O Mobile Runner está fechado.', acao: 'Abra o Mobile Runner.' });
  try {
    const { stdout } = await run(config.claude || 'claude', ['mcp', 'get', 'mobile-runner']);
    checks.push(/mobile-runner/.test(stdout) ? { ok: true, texto: 'Claude ligado ao Runner (MCP mobile-runner).' } : { ok: false, texto: 'O Claude não está ligado ao Runner.', acao: 'Abra Agentes no Mobile Runner e toque em Conectar.' });
  } catch { checks.push({ ok: false, texto: 'O Claude não está ligado ao Runner, ou não respondeu.', acao: 'Abra Agentes no Mobile Runner e toque em Conectar.' }); }
  const plugin = (manifest ?? await read(path.join(path.dirname(new URL(import.meta.url).pathname), '..', '.claude-plugin', 'plugin.json')))?.version;
  const runner = (await read(path.join(dataDir, 'install.json')))?.installedVersion;
  if (!runner) checks.push({ ok: true, texto: `Versão do plugin ${plugin}; a do Runner não está registrada neste computador.` });
  else checks.push(runner === plugin ? { ok: true, texto: `Plugin e Runner na versão ${plugin}.` } : { ok: false, texto: `O plugin está na versão ${plugin} e o Runner na ${runner}.`, acao: 'Abra o Mobile Runner: ele atualiza o plugin sozinho.' });
  return checks;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const checks = await diagnosticar();
  for (const check of checks) console.log(`${check.ok ? 'ok   ' : 'ERRO '} ${check.texto}${check.acao ? ` ${check.acao}` : ''}`);
  process.exitCode = checks.every(check => check.ok) ? 0 : 1;
}
