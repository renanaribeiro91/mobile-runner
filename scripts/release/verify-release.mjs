// One-command release verification: quality gates plus the "user from zero" proof with a public project.
// node scripts/release/verify-release.mjs [--skip-gates] [--project <dir>]   (default project: clone of ionic-team/photo-gallery-capacitor-ng)
// Evidence goes to a temporary data dir; nothing is written to the project or to ~/.mobile-runner.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const args = process.argv.slice(2);
const skipGates = args.includes('--skip-gates');
const projectArg = args.includes('--project') ? args[args.indexOf('--project') + 1] : null;
const results = [];
const record = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); };
const run = (name, command, commandArgs, options = {}) => {
  const started = Date.now();
  const result = spawnSync(command, commandArgs, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...options });
  record(name, result.status === 0, `${((Date.now() - started) / 1000).toFixed(1)} s${result.status === 0 ? '' : `, exit ${result.status}`}`);
  return result;
};

if (!skipGates) {
  for (const script of ['typecheck', 'lint', 'build', 'test', 'test:integration', 'test:ui']) run(`gate ${script}`, 'npm', ['run', script]);
}

const work = await mkdtemp(path.join(os.tmpdir(), 'mr-verify-'));
const data = path.join(work, 'data');
const home = path.join(work, 'home');
// Minimal PATH simulates a machine with no developer tools beyond the OS.
const env = { HOME: home, PATH: '/usr/bin:/bin:/usr/sbin:/sbin', MR_DATA_DIR: data };
const cli = (...cliArgs) => {
  const result = spawnSync(process.execPath, [path.join(root, 'src/cli.mjs'), ...cliArgs, '--json'], { env, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  try { return JSON.parse(result.stdout); } catch { return { code: 'NOT_JSON', stdout: result.stdout.slice(0, 300), stderr: result.stderr.slice(0, 300) }; }
};

try {
  let project = projectArg;
  if (!project) {
    project = path.join(work, 'public-project');
    const cloned = spawnSync('git', ['clone', '--depth', '1', 'https://github.com/ionic-team/photo-gallery-capacitor-ng', project], { encoding: 'utf8' });
    record('clone do projeto público', cloned.status === 0, cloned.status === 0 ? '' : cloned.stderr.slice(0, 120));
    if (cloned.status !== 0) throw new Error('CLONE_FAILED');
  }
  const doctor = cli('doctor');
  record('doctor lista pré-requisitos com ação', Array.isArray(doctor.prerequisites) && doctor.prerequisites.every(item => item.status === 'ok' || item.fix));
  const draft = cli('projects', 'draft', '--path', project);
  record('rascunho do contrato gerado', Object.values(draft.contract?.environments ?? {}).some(environment => environment.web), draft.code ?? '');
  const added = cli('repos', 'add', '--path', project);
  record('projeto cadastrado por inspeção', typeof added.id === 'string', added.code ?? '');
  const repos = cli('repos', 'list').repositories ?? [];
  const entry = repos.find(item => item.id === added.id);
  const stage = Object.keys(entry?.manifest?.stages ?? {}).find(name => !entry.manifest.stages[name]?.production) ?? Object.keys(entry?.manifest?.stages ?? {})[0];
  const plan = () => cli('session', 'plan', '--repo', added.id, '--stage', stage, '--platform', 'web');
  let planned = plan();
  const nodeBlock = planned.items?.find(item => item.code === 'NODE_RUNTIME_MISSING');
  if (nodeBlock) {
    record('plano bloqueia com a ação de instalar Node', /\d+\.\d+\.\d+/.test(nodeBlock.message ?? ''), nodeBlock.message?.slice(0, 80));
    const version = /(\d+\.\d+\.\d+)/.exec(nodeBlock.message)?.[1];
    const installed = cli('doctor', '--install', `node@${version}`, '--yes');
    record('Runner instala o Node pedido', installed.status === 'INSTALLED', version);
    planned = plan();
  }
  record('plano pronto', planned.status === 'READY', planned.status);
  if (planned.status === 'READY') {
    const child = spawn(process.execPath, [path.join(root, 'src/cli.mjs'), 'session', 'start', '--repo', added.id, '--stage', stage, '--platform', 'web', '--plan-digest', planned.planDigest, '--json'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', chunk => { out += chunk; });
    const deadline = Date.now() + 10 * 60 * 1000;
    const firstLine = () => { try { return JSON.parse(out.split('\n')[0]); } catch { return null; } }; // only a complete JSON line counts
    while (Date.now() < deadline && !firstLine() && child.exitCode === null) await new Promise(resolve => setTimeout(resolve, 2000));
    const session = firstLine() ?? {};
    const http = session.serverUrl ? await fetch(session.serverUrl).then(response => response.status, () => 0) : 0;
    record('sessão Web abre e responde', session.state === 'RUNNING' && http === 200, `${session.readiness ?? session.code ?? 'sem estado'} http ${http}`);
    // The CLI may already have exited (a failed start prints its error and ends): do not wait for an event that already fired.
    if (child.exitCode === null && child.signalCode === null) {
      const exited = new Promise(resolve => child.once('exit', resolve));
      child.kill('SIGINT');
      const timer = setTimeout(() => child.kill('SIGKILL'), 30000);
      await exited;
      clearTimeout(timer);
    }
    const after = session.serverUrl ? await fetch(session.serverUrl).then(response => response.status, () => 0) : 0;
    record('parada limpa (porta liberada)', after === 0);
  }
} catch (error) {
  record('verificação do zero', false, error.message);
} finally {
  await rm(work, { recursive: true, force: true });
}

const failed = results.filter(result => !result.ok);
const report = path.join(os.tmpdir(), `mobile-runner-verify-${Date.now()}.json`);
await writeFile(report, JSON.stringify({ at: new Date().toISOString(), results }, null, 2), { mode: 0o600 });
console.log(`\n${results.length - failed.length}/${results.length} verificações ok. Relatório: ${report}`);
process.exit(failed.length ? 1 : 0);
