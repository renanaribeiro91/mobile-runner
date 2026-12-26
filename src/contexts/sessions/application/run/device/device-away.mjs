import { setTimeout as delay } from 'node:timers/promises';
import { errorMessages } from '../../../../../shared/domain/errors/error-messages.mjs';
import { connectionLost, goesAway } from '../../../../devices/domain/control/connection/device-away.mjs';
import { DROPS } from './device-away.constants.mjs';

/** What a session does when its device leaves in the middle of a step: it says so once, waits for the device and does the step again. Stop ends the wait. */
export function createDeviceAway({ devices, phase, awayPollMs = 2000 }) {
  /** `false` only when the device is known not to answer now. */
  const present = (platform, id) => goesAway(platform, id) && devices.devicePresent ? devices.devicePresent(platform, id).catch(() => undefined) : Promise.resolve(undefined);

  async function whileConnected(entry, platform, id, work) {
    const { signal } = entry.controller;
    for (let drops = 0; ;) {
      try { return await work(); }
      catch (error) {
        if (signal.aborted) throw error;
        if (await present(platform, id) === false) {
          await phase(entry, 'DEVICE_AWAY', errorMessages.DEVICE_AWAY, 'warn');
          while (await present(platform, id) === false) await delay(awayPollMs, undefined, { signal });
          await phase(entry, 'DEVICE_AWAY', 'O aparelho voltou. Continuando de onde parou.');
        } else if (!connectionLost(error) || ++drops > DROPS) throw error;
        else await delay(awayPollMs, undefined, { signal });
      }
    }
  }

  return { present, whileConnected };
}
