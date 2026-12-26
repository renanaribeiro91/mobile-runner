import net from 'node:net';
import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { fetchLocal } from '../../../../../shared/network/loopback.mjs';
import { LOOPBACKS } from '../../../../../shared/network/loopback.constants.mjs';
import { portOwnership } from '../../../../../shared/process/ports/port-listeners.mjs';
import { PROBE_TIMEOUT_MS, SAMPLE_CHARS, ENOUGH_CHARS, HTML_PAGE } from './probes.constants.mjs';

export async function assertPortOwner(port, processGroup) {
  const ownership = await portOwnership(port, processGroup).catch(() => { throw new RunnerError('PORT_OWNER_UNVERIFIED'); });
  requireCondition(ownership.listeners.length > 0, 'PORT_OWNER_UNVERIFIED');
  requireCondition(ownership.foreign.length === 0, 'PORT_OWNER_MISMATCH');
}

export async function assertPortFree(port) {
  const socket = net.createServer();
  try {
    await new Promise((resolve, reject) => {
      socket.once('error', reject);
      socket.listen({ host: '127.0.0.1', port, exclusive: true }, resolve);
    });
  } catch (error) { throw new RunnerError('PORT_UNAVAILABLE', { port, reason: error.code }); }
  await new Promise((resolve, reject) => socket.close(error => error ? reject(error) : resolve()));
}

async function firstText(reader) {
  const decoder = new TextDecoder();
  let text = '';
  while (text.length < SAMPLE_CHARS) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value.subarray(0, SAMPLE_CHARS - text.length), { stream: true });
    if (text.trimStart().length >= ENOUGH_CHARS) break;
  }
  return text.trim();
}

/** Whether the address answers with the artifact itself, and not with the app's fallback page. */
export async function artifactResponds(url) {
  try {
    const response = await fetchLocal(url, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS), redirect: 'error', cache: 'no-store' });
    if (response.status !== 200) { await response.body?.cancel(); return false; }
    if (!response.body) return false;
    const reader = response.body.getReader();
    try {
      const text = await firstText(reader);
      return text.length > 0 && !HTML_PAGE.test(text);
    } finally { await reader.cancel(); }
  } catch { return false; }
}

/** Any non-error HTTP answer means serving. */
export async function httpResponds(port, readyPath) {
  for (const host of LOOPBACKS) {
    try {
      const response = await fetch(`http://${host}:${port}${readyPath}`, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS), redirect: 'manual', cache: 'no-store' });
      await response.body?.cancel();
      if (response.status < 400) return true;
    } catch { /* Not serving on this address yet. */ }
  }
  return false;
}
