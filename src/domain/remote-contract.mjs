// @ts-check
import { isRunnerEndpointUrl } from './network-endpoint.mjs';
import { requireCondition, freeze } from './errors.mjs';

export function pinRemote({ url, version, source }) {
  let parsed;
  try { parsed = new URL(url); } catch { requireCondition(false, 'REMOTE_PIN_REQUIRED'); }
  requireCondition(['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password &&
    !parsed.search && !parsed.hash && parsed.pathname.endsWith('/remoteEntry.js'), 'REMOTE_PIN_INVALID');
  requireCondition(typeof version === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(version), 'REMOTE_VERSION_REQUIRED');
  if (source === 'published') {
    requireCondition(parsed.protocol === 'https:' && parsed.pathname.split('/').includes(version) &&
      !['latest', 'main', 'master', 'current'].includes(version), 'REMOTE_IMMUTABLE_URL_REQUIRED');
  // A local remote is this machine, seen either directly or through an address the Runner gives a device.
  } else requireCondition(source === 'local' && (['localhost', '[::1]'].includes(parsed.hostname) || isRunnerEndpointUrl(parsed.href.replace(/[^/]*$/, ''))), 'REMOTE_PIN_INVALID');
  return freeze({ url: parsed.href, version, source, exposes: ['RemoteModules', './Services'] });
}
