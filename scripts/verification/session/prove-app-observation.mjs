// Proof driver for the app observation (console and network on Web, Android and iOS): reads a running session through the
// same MCP tools an agent uses, over the Runner's local socket, and prints what they return. Start the session first (Web:
// open it with "Abrir no navegador" and use the app; Android: emulator mobile-runner-36; iPhone: Simulator or the cable
// iPhone with Web Inspector on), then:
//   node scripts/verification/session/prove-app-observation.mjs <session-id> [--request-first-http]
import { handleMessage, callRunner } from '../../../src/mcp.mjs';

const [session, ...flags] = process.argv.slice(2);
if (!session) { console.error('uso: node scripts/verification/session/prove-app-observation.mjs <id-da-sessão> [--request-first-http]'); process.exit(2); }
const ask = async (name, args) => {
  const started = performance.now();
  const reply = await handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, callRunner, '');
  const { content, isError } = reply.result;
  console.log(`\n## ${name} (${Math.round(performance.now() - started)} ms)${isError ? ' [erro]' : ''}\n${content.map(item => item.text).join('\n')}`);
  return content[0]?.text ?? '';
};
await ask('session_summary', { session });
const logs = await ask('session_logs', { session, channel: ['console', 'http'], limit: 50 });
if (flags.includes('--request-first-http')) {
  const line = logs.split('\n').find(text => /^\S+ \S+ http /.test(text));
  if (line) await ask('session_request', { session, id: line.split(' ')[0] });
}
await ask('session_logs', { session, channel: ['console'], severity: 'error', limit: 20 });
