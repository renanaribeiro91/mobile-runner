// @ts-check
import { freeze, requireCondition } from './errors.mjs';

/** Android Emulator's documented alias for the host machine's loopback. */
export const EMULATOR_HOST_ALIAS = '10.0.2.2';

/**
 * Who must reach a Runner-served endpoint, and which kind of address that consumer can use:
 * - loopback: the Mac itself, the iOS Simulator (shares host networking) and Android over `adb reverse`;
 * - emulator-alias: Android Emulator without reverse forwarding;
 * - lan: a physical device on the same network (iPhone Live Reload over USB/Wi-Fi, Android without reverse).
 */
export const ENDPOINT_AUDIENCES = freeze({
  'host-browser': 'loopback',
  'ios-simulator': 'loopback',
  'android-adb-reverse': 'loopback',
  'android-emulator': 'emulator-alias',
  'physical-device': 'lan',
});

const privateIpv4 = /^(?:10\.(?:\d{1,3}\.){2}\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$/;

const deviceIpv6 = /^(?:\[[0-9a-f:]+\]|(?:[0-9a-f]{1,4}-){7}[0-9a-f]{1,4}\.sslip\.io|(?=[^.]*--)(?!.*---)[0-9a-f-]{3,39}\.sslip\.io)$/i;

/** Pure value: the URL a given audience uses to reach a port served by the Runner on this machine. */
export function endpointFor({ audience, port, path = '/', lanAddress }) {
  const kind = ENDPOINT_AUDIENCES[audience];
  requireCondition(kind, 'ENDPOINT_AUDIENCE_INVALID');
  requireCondition(Number.isInteger(port) && port > 0 && port < 65536, 'PORT_INVALID');
  requireCondition(typeof path === 'string' && path.startsWith('/') && !/[\s?#]/.test(path), 'ENDPOINT_PATH_INVALID');
  const host = kind === 'loopback' ? '127.0.0.1' : kind === 'emulator-alias' ? EMULATOR_HOST_ALIAS : lanAddress;
  requireCondition(kind !== 'lan' || privateIpv4.test(host ?? '') || deviceIpv6.test(host ?? ''), 'ENDPOINT_LAN_UNAVAILABLE');
  return freeze({ audience, kind, host, port, url: `http://${host}:${port}${path}` });
}

/** True only for URLs endpointFor can produce: never public hosts, credentials, or non-HTTP schemes. */
export function isRunnerEndpointUrl(value) {
  let url; try { url = new URL(value); } catch { return false; }
  return url.protocol === 'http:' && !url.username && !url.password && !url.search && !url.hash &&
    (['127.0.0.1', 'localhost', EMULATOR_HOST_ALIAS].includes(url.hostname) || privateIpv4.test(url.hostname) || deviceIpv6.test(url.hostname));
}
