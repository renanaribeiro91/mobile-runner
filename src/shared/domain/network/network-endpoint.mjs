// @ts-check
import { freeze, requireCondition } from '../errors/errors.mjs';
import { ENDPOINT_AUDIENCES, privateIpv4, deviceIpv6 } from './network-endpoint.constants.mjs';

/** Pure value: the URL a given audience uses to reach a port served by the Runner on this machine. */
export function endpointFor({ audience, port, path = '/', lanAddress }) {
  const kind = ENDPOINT_AUDIENCES[audience];
  requireCondition(kind, 'ENDPOINT_AUDIENCE_INVALID');
  requireCondition(Number.isInteger(port) && port > 0 && port < 65536, 'PORT_INVALID');
  requireCondition(typeof path === 'string' && path.startsWith('/') && !/[\s?#]/.test(path), 'ENDPOINT_PATH_INVALID');
  const host = kind === 'loopback' ? '127.0.0.1' : lanAddress;
  requireCondition(kind !== 'lan' || privateIpv4.test(host ?? '') || deviceIpv6.test(host ?? ''), 'ENDPOINT_LAN_UNAVAILABLE');
  return freeze({ audience, kind, host, port, url: `http://${host}:${port}${path}` });
}

/** True only for URLs endpointFor can produce: never public hosts, credentials, or non-HTTP schemes. */
export function isRunnerEndpointUrl(value) {
  let url; try { url = new URL(value); } catch { return false; }
  return url.protocol === 'http:' && !url.username && !url.password && !url.search && !url.hash &&
    (['127.0.0.1', 'localhost'].includes(url.hostname) || privateIpv4.test(url.hostname) || deviceIpv6.test(url.hostname));
}
