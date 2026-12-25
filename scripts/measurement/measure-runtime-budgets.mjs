// Measures the performance.md budgets that need no installed app: cached Plan, QR and (optionally) Stop.
// Usage: node scripts/measurement/measure-runtime-budgets.mjs <repo> <stage> [--stop-session <id>] [--source local|branch]
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import { resolveBinary } from '../../src/shared/process/execution/resolve-binary.mjs';
import { startShareProxy } from '../../src/contexts/device-route/infrastructure/sharing/share-proxy.mjs';

const exec = promisify(execFile);
const [repo, stage, ...rest] = process.argv.slice(2);
if (!repo || !stage) throw new Error('ARGUMENT_INVALID');
const option = name => rest.includes(`--${name}`) ? rest[rest.indexOf(`--${name}`) + 1] : undefined;
const node = await resolveBinary('node');
const cli = (...args) => exec(node, ['src/cli.mjs', ...args, '--json'], { maxBuffer: 2 ** 24 }).then(({ stdout }) => stdout);
const timed = async run => { const start = performance.now(); await run(); return Math.round(performance.now() - start); };
const p95 = values => [...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1];
const planArgs = ['session', 'plan', '--repo', repo, '--stage', stage, '--source', option('source') ?? 'local'];

await cli(...planArgs); // warms the dependency and runtime caches; not counted
const plan = []; for (let i = 0; i < 5; i++) plan.push(await timed(() => cli(...planArgs)));
const qr = []; for (let i = 0; i < 20; i++) { const share = await startShareProxy({ targetPort: 1024, address: '127.0.0.1' }); qr.push(share.qrMs); await share.stop(); }
const report = { cpu: os.cpus()[0].model, os: os.release(), nodeVersion: process.version,
  cachedPlanMs: { samples: plan, p95: p95(plan), budget: 2000 }, qrMs: { p95: p95(qr), max: Math.max(...qr), budget: 200 } };
const session = option('stop-session');
if (session) report.stopMs = { value: await timed(() => cli('session', 'stop', '--session', session)), budget: 5000 };
console.log(JSON.stringify(report));
