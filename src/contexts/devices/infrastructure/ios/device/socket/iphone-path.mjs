// @ts-check
import { openDeviceStream, openNetworkPort } from '../../../connection/network/device-network.mjs';
import { openDevicePort } from './ios-device-socket.mjs';
import { REREAD_MS } from './iphone-path.constants.mjs';

/** @typedef {{ udid: string, hostname?: string, tunnel?: string, reachable: boolean }} Reach */

/**
 * How this Mac reaches a port of one physical iPhone: the cable, else the CoreDevice tunnel (it works with or without a VPN and without the Local Network permission), else the Wi-Fi.
 * iOS closes the tunnel while nobody uses the phone and gives it a new address each time, so every failure reads it again. While the Mac still sees the phone a failure
 * is `DEVICE_CONNECT_FAILED` (the tunnel may take a minute to open); `DEVICE_NOT_CONNECTED` means the Mac does not see the phone either.
 * @param {{ hardware: Reach, read: () => Promise<Reach>, connect?: any, peers?: () => string[], usb?: typeof openDevicePort, network?: typeof openNetworkPort, now?: () => number }} deps
 */
export function createIphonePath({ hardware, read, connect, peers = () => [], usb = openDevicePort, network = openNetworkPort, now = Date.now }) {
  let known = hardware;
  let reading = false, readAt = -Infinity;
  const reread = () => {
    if (reading || now() - readAt < REREAD_MS) return;
    reading = true; readAt = now();
    void read().then(found => { known = found; }, error => { if (error?.code === 'DEVICE_UNREACHABLE') known = { ...known, tunnel: undefined, reachable: false }; }).finally(() => { reading = false; });
  };
  return {
    /** @param {number} port @param {() => string[]} [announced] the address the agent said it listens on */
    open: (port, announced = () => []) => openDeviceStream({
      usb: () => usb({ udid: hardware.udid, port }),
      network: () => network({ hostname: hardware.hostname, port, connect, extra: () => [...(known.tunnel ? [known.tunnel] : []), ...announced(), ...peers()] }),
    }).catch(error => {
      reread();
      throw error?.message === 'DEVICE_NOT_CONNECTED' && known.reachable ? new Error('DEVICE_CONNECT_FAILED') : error;
    }),
  };
}
