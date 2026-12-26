import { deviceLabel, deviceNote, deviceUsable } from '../../install/model/device-label';
import type { DeviceState } from '../../install/types/install-file.types';

/** One option per device, with how it is connected and why it cannot be chosen. */
export function DeviceOptions({ devices }: { devices: { id: string; name: string; state: DeviceState; connection?: 'usb' | 'wifi' }[] }) {
  return <>{devices.map(item => <option key={item.id} value={item.id} disabled={!deviceUsable(item.state)}>{deviceLabel(item)}{deviceNote(item.state)}</option>)}</>;
}
