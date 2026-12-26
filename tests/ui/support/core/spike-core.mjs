import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { killTree } from '../../../../src/shared/process/termination/kill-tree.mjs';
import { randomUUID } from 'node:crypto';

let child, sessionId;
process.parentPort.on('message', async ({ data: { id, channel, payload } }) => {
  try {
    let result;
    if (channel === 'doctor.run') result = { prerequisites: [{ id: 'node', prerequisite: { code: 'NODE_REQUIRED', title: 'Node.js', url: null, instructions: [], installId: 'node' }, status: 'blocked', version: '24', message: 'Node: o projeto usa Node 24, que não está instalado. Instale em Ajustes.' }] };
    else if (channel === 'catalog.list') result = [];
    else if (channel === 'settings.get') result = { corporateCaFile: null };
    else if (channel === 'prerequisites.catalog') result = { prerequisites: [{ code: 'NODE_REQUIRED', title: 'Node.js', instructions: [], installId: 'node' }] };
    else if (channel === 'doctor.install') {
      result = { id: 'node', version: payload.version, status: payload.action === 'cancel' ? 'cancelling' : 'started' };
      if (payload.action === 'cancel') setTimeout(() => process.parentPort.postMessage({ event: 'doctor.install', payload: { id: 'node', version: payload.version, status: 'cancelled' } }), 20);
    } else if (channel === 'session.start') {
      if (child) throw new Error('SESSION_ACTIVE');
      const script = "const c=require('node:child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});process.stdout.write(String(c.pid)+'\\n');setInterval(()=>{},1000)";
      child = spawn(process.env.MR_TEST_NODE, ['-e', script], { detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'ignore'] });
      child.stdout.setEncoding('utf8');
      const [data] = await once(child.stdout, 'data');
      sessionId = randomUUID();
      result = { sessionId, pid: child.pid, grandchild: Number(data.trim()) };
    } else if (channel === 'session.stop') {
      if (!child || payload.sessionId !== sessionId) throw new Error('SESSION_NOT_FOUND');
      const closed = once(child, 'close'); await killTree(child.pid); await closed; child = null; result = { stopped: true };
    } else throw new Error('COMMAND_INVALID');
    process.parentPort.postMessage({ id, ok: true, result });
  } catch (error) { process.parentPort.postMessage({ id, ok: false, error: { code: error.message } }); }
});
