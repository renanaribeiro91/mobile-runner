// @ts-check
import { freeze } from '../errors/errors.mjs';

/**
 * Who must reach a Runner-served endpoint, and which kind of address that consumer can use:
 * - loopback: the Mac itself, the iOS Simulator (shares host networking), every Android over `adb reverse` and a physical iPhone over the relay of the
 *   Runner's agent on it (the iPhone's `adb reverse`): a secure context for the WebView, and no connection comes into the Mac from the network;
 * - lan: the physical iPhone on the same network, when its agent cannot run.
 */
export const ENDPOINT_AUDIENCES = freeze({
  'host-browser': 'loopback',
  'ios-simulator': 'loopback',
  'android-adb-reverse': 'loopback',
  'ios-device-reverse': 'loopback',
  'physical-device': 'lan',
});
export const privateIpv4 = /^(?:10\.(?:\d{1,3}\.){2}\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$/;
export const deviceIpv6 = /^(?:\[[0-9a-f:]+\]|(?:[0-9a-f]{1,4}-){7}[0-9a-f]{1,4}\.sslip\.io|(?=[^.]*--)(?!.*---)[0-9a-f-]{3,39}\.sslip\.io)$/i;
