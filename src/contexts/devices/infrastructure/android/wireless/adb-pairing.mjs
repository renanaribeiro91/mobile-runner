// @ts-check
import { setTimeout as delay } from 'node:timers/promises';
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { androidTool } from '../../../../toolchain/infrastructure/android/android-sdk.mjs';
import { run } from '../../connection/device-command.mjs';
import { connectPhone, listenWireless } from './adb-wireless.mjs';
import { wifiWay } from './wifi-way.mjs';

const ASK_MS = 500;
/** A phone showing its code announces itself; it is heard within a few seconds. */
const FIND_TRIES = 16;
const CONNECT_TRIES = 16;

const hostOf = (/** @type {string} */ address) => address.replace(/:\d+$/, '');

/**
 * Lets this computer use an Android phone over Wi-Fi with no cable: the phone shows a six-digit code, and its address is found by itself on the network.
 * @param {string} code @param {{ adb?: () => Promise<string>, exec?: typeof run, listen?: typeof listenWireless, wait?: (ms: number) => Promise<unknown>, way?: typeof wifiWay }} [deps]
 */
export async function pairAndroid(code, { adb: tool = () => androidTool('adb'), exec = run, listen = listenWireless, wait = delay, way = wifiWay } = {}) {
  const adb = await tool();
  return listen(async heard => {
    let asking = await heard('pairing');
    for (let tries = 1; !asking.length && tries < FIND_TRIES; tries++) { await wait(ASK_MS); asking = await heard('pairing'); }
    if (!asking.length) throw new RunnerError('ANDROID_PAIR_NOT_FOUND');
    let host = '';
    for (const { address } of asking) {
      if (await exec(adb, ['pair', await way(address), code], 15000).then(() => true, () => false)) { host = hostOf(address); break; }
    }
    if (!host) throw new RunnerError('ANDROID_PAIR_REFUSED');
    for (let tries = 0; tries < CONNECT_TRIES; tries++) {
      for (const { address } of await heard('connect')) if (hostOf(address) === host && await connectPhone(adb, await way(address), exec)) return { connected: true };
      await wait(ASK_MS);
    }
    throw new RunnerError('ANDROID_PAIR_NOT_CONNECTED');
  });
}
