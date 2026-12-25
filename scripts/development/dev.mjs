import { createServer } from 'vite';
import { spawn } from 'node:child_process';
import electron from 'electron';

const server = await createServer({ configFile: 'vite.config.mjs' });
await server.listen();
const child = spawn(electron, ['.'], { env: { ...process.env, VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] }, stdio: 'inherit', shell: false });
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => child.kill(signal));
child.once('error', async error => { console.error(error.message); await server.close(); process.exitCode = 1; });
child.once('close', async code => { await server.close(); process.exitCode = code ?? 1; });
