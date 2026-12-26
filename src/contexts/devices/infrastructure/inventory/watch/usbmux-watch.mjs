// @ts-check
import net from 'node:net';
import { decodeXml } from '../../../../../shared/text/plain/plist.mjs';
import { muxPacket } from '../../ios/device/socket/ios-device-socket.mjs';
import { USBMUXD } from '../../ios/device/socket/ios-device-socket.constants.mjs';
import { createRetry } from './watch-retry.mjs';

/**
 * Listens to usbmuxd: it announces each iPhone plugged in or out as it happens, so nothing has to ask the phones.
 * @param {{ onChange: (devices: { id: number, udid: string, connection: string }[]) => void, socketPath?: string, connect?: typeof net.createConnection, timers?: { set: typeof setTimeout, clear: typeof clearTimeout } }} deps
 */
export function watchUsbmux({ onChange, socketPath = USBMUXD, connect = net.createConnection, timers = { set: setTimeout, clear: clearTimeout } }) {
  let socket;
  const attached = new Map();
  const { retry, reset, stop: end } = createRetry(open, timers);
  function open() {
    attached.clear();
    let pending = Buffer.alloc(0);
    socket = connect(socketPath);
    socket.once('connect', () => { reset(); socket?.write(muxPacket({ MessageType: 'Listen' })); onChange([]); });
    socket.on('data', chunk => {
      pending = Buffer.concat([pending, chunk]);
      while (pending.length >= 16 && pending.length >= pending.readUInt32LE(0)) {
        const size = pending.readUInt32LE(0);
        /** @type {any} */
        const reply = decodeXml(pending.subarray(16, size).toString('utf8'));
        pending = pending.subarray(size);
        if (reply?.MessageType === 'Attached') attached.set(reply.DeviceID, { id: reply.DeviceID, udid: reply.Properties?.SerialNumber ?? '', connection: reply.Properties?.ConnectionType ?? 'USB' });
        else if (reply?.MessageType === 'Detached') attached.delete(reply.DeviceID);
        else continue;
        onChange([...attached.values()]);
      }
    });
    socket.once('error', () => {});
    socket.once('close', () => { socket = undefined; attached.clear(); onChange([]); retry(); });
  }
  open();
  return { stop() { end(); socket?.destroy(); socket = undefined; } };
}
