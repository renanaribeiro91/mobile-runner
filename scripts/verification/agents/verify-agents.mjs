// Prova o caminho do agente com o app real: abre o Electron, conecta pelo MCP, inicia as sessões pedidas
// (cada uma ligada à anterior, como em "Rodar junto com"), coleta print, vídeo e evidências e para tudo.
// Uso: node scripts/verification/agents/verify-agents.mjs <dataDir> <ambiente> <projeto>@<branch>[#<plataforma>[#<aparelho>]] [...]
import { _electron as electron } from '@playwright/test';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

const [dataDir, environment, ...specs] = process.argv.slice(2);
if (!dataDir || !environment) throw new Error('Uso: node scripts/verification/agents/verify-agents.mjs <dataDir> <ambiente> <projeto>@<branch>[#plataforma[#aparelho]] ...');

function mcpClient() {
  const child = spawn(process.execPath, ['src/cli.mjs', 'mcp'], { env: { ...process.env, MR_DATA_DIR: dataDir }, stdio: ['pipe', 'pipe', 'inherit'] });
  const pending = new Map();
  let next = 0;
  createInterface({ input: child.stdout }).on('line', line => {
    const message = JSON.parse(line);
    pending.get(message.id)?.(message);
    pending.delete(message.id);
  });
  const request = (method, params = {}) => new Promise(resolve => {
    const id = ++next;
    pending.set(id, resolve);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  const call = async (name, args = {}) => {
    const { result } = await request('tools/call', { name, arguments: args });
    const text = result.content.filter(item => item.type === 'text').map(item => item.text).join('\n');
    if (result.isError) throw new Error(`${name}: ${text}`);
    const images = result.content.filter(item => item.type === 'image').length;
    let parsed;
    try { parsed = JSON.parse(text); } catch { return images ? { text, images } : text; }
    return Array.isArray(parsed) || !images ? parsed : { ...parsed, images };
  };
  return { request, call, close: () => child.kill() };
}

async function until(read, done, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (done(value)) return value;
    if (Date.now() > deadline) throw new Error(`Tempo esgotado: ${label} (${JSON.stringify(value)})`);
    await new Promise(resolve => setTimeout(resolve, 3000));
  }
}

const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: dataDir } });
const mcp = mcpClient();
const started = [];
try {
  await (await app.firstWindow()).waitForLoadState('domcontentloaded');
  const init = await mcp.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'verify-agents', version: '1' } });
  console.log('INITIALIZE', init.result.serverInfo.name, init.result.protocolVersion);
  console.log('TOOLS', (await mcp.request('tools/list')).result.tools.map(tool => tool.name).join(' '));
  console.log('STATUS', JSON.stringify(await until(() => mcp.call('runner_status').catch(error => error.message), value => typeof value === 'object', 60000, 'núcleo pronto')));
  let previous;
  for (const spec of specs) {
    const [target, platform = 'web', device] = spec.split('#');
    const [project, branch] = target.split('@');
    const selection = { project, environment, platform, branch, ...(process.env.MR_VERIFY_VARIANT ? { variant: process.env.MR_VERIFY_VARIANT } : {}), ...(device ? { device } : {}), ...(previous ? { linkTo: [previous.id] } : {}) };
    const plan = await mcp.call('session_plan', selection);
    console.log('PLAN', project, platform, JSON.stringify(plan).slice(0, 600));
    if (plan.status !== 'READY') throw new Error(`Plano de ${project} não está pronto: ${plan.status}`);
    const { id } = await mcp.call('session_start', { ...selection, planDigest: plan.planDigest });
    started.push(id);
    const live = await until(async () => (await mcp.call('sessions_list')).find(item => item.id === id) ?? null,
      item => ['RUNNING', 'APP_READY', 'FAILED', 'STOPPED'].includes(item?.state), 30 * 60000, `${project} em execução`);
    console.log('SESSION', project, JSON.stringify(live));
    if (!['RUNNING', 'APP_READY'].includes(live.state)) throw new Error(`${project} terminou em ${live.state}`);
    previous = live;
  }
  if (previous) {
    const session = previous.id;
    console.log('CAPTURE', JSON.stringify(await mcp.call('session_capture', { session }).catch(error => error.message)).slice(0, 300));
    const recording = await mcp.call('session_record_start', { session }).catch(error => error.message);
    console.log('RECORD_START', JSON.stringify(recording));
    await new Promise(resolve => setTimeout(resolve, 6000));
    if (!String(recording).includes(':')) console.log('RECORD_STOP', JSON.stringify(await mcp.call('session_record_stop', { session })).slice(0, 400));
    console.log('LOGS', String(await mcp.call('session_logs', { session, limit: 5 })).slice(0, 800));
    console.log('EVIDENCE', JSON.stringify(await mcp.call('session_evidence', { session, title: 'Prova do caminho do agente', notes: 'Gerado por scripts/verification/agents/verify-agents.mjs' })).slice(0, 1200));
  }
} finally {
  if (process.env.MR_VERIFY_KEEP !== '1') {
    for (const session of started.reverse()) await mcp.call('session_stop', { session }).catch(error => console.log('STOP', error.message));
    await app.close();
  }
  mcp.close();
}
