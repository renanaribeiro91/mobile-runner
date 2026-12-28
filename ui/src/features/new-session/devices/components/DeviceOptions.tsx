import { deviceLabel, deviceNote, deviceUsable } from '../../install/model/device-label';
import type { Device, Platform } from '../../install/types/install-file.types';
import { groupsOf } from '../model/device-groups';

/** One option per device, phones apart from emulators and simulators, with how it is connected and why it cannot be chosen. */
export function DeviceOptions({ platform, devices }: { platform: Platform; devices: Device[] }) {
  return <>{groupsOf(platform, devices).map(group => <optgroup key={group.label} label={group.label}>
    {group.devices.map(item => <option key={item.id} value={item.id} disabled={!deviceUsable(item.state)}>{deviceLabel(item)}{deviceNote(item)}</option>)}</optgroup>)}</>;
}
