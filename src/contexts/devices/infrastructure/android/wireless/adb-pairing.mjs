// @ts-check
import { setTimeout as delay } from 'node:timers/promises';
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { androidTool } from '../../../../toolchain/infrastructure/android/android-sdk.mjs';
import { run } from '../../connection/command/device-command.mjs';
import { connectPhone, listenWireless } from './adb-wireless.mjs';
import { overWifi } from './wifi-way.mjs';
import { ASK_MS, FIND_TRIES, CONNECT_TRIES } from './adb-pairing.constants.mjs';

const hostOf = (/** @type {string} */ address) => address.replace(/:\d+$/, '');

/** adb says it could not start when the phone was out of reach; anything else is the phone's own no. @param {string} adb @param {string} address @param {string} code @param {typeof run} exec @returns {Promise<import('./wifi-way.mjs').Answer>} */
const pairPhone = (adb, address, code, exec) => exec(adb, ['pair', address, code], 15000).then(() => 'done', error => /Unable to start|timed? ?out|SIGTERM/i.test(`${error?.message} ${error?.stdout ?? ''} ${error?.stderr ?? ''}`) || error?.killed ? 'unreachable' : 'refused');

/**
 * Lets this computer use an Android phone over Wi-Fi with no cable: the phone shows a six-digit code, and its address is found by itself on the network.
 * @param {string} code @param {{ adb?: () => Promise<string>, exec?: typeof run, listen?: typeof listenWireless, wait?: (ms: number) => Promise<unknown>, way?: typeof overWifi }} [deps]
 */
export async function pairAndroid(code, { adb: tool = () => androidTool('adb'), exec = run, listen = listenWireless, wait = delay, way = overWifi } = {}) {
  const adb = await tool();
  return listen(async heard => {
    let asking = await heard('pairing');
    for (let tries = 1; !asking.length && tries < FIND_TRIES; tries++) { await wait(ASK_MS); asking = await heard('pairing'); }
    if (!asking.length) throw new RunnerError('ANDROID_PAIR_NOT_FOUND');
    let host = '';
    for (const { address } of asking) {
      if ((await way(address, at => pairPhone(adb, at, code, exec))).result === 'done') { host = hostOf(address); break; }
    }
    if (!host) throw new RunnerError('ANDROID_PAIR_REFUSED');
    for (let tries = 0; tries < CONNECT_TRIES; tries++) {
      for (const { address } of await heard('connect')) if (hostOf(address) === host && (await way(address, at => connectPhone(adb, at, exec))).result === 'done') return { connected: true };
      await wait(ASK_MS);
    }
    throw new RunnerError('ANDROID_PAIR_NOT_CONNECTED');
  });
}
