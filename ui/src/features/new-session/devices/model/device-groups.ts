import type { Device, Platform } from '../../install/types/install-file.types';

/** Real phones first and by themselves: a simulator named "iPhone" is never taken for one. */
export const groupsOf = (platform: Platform, devices: Device[]) => [
  { label: platform === 'ios' ? 'iPhone de verdade' : 'Celulares', devices: devices.filter(device => device.physical) },
  { label: platform === 'ios' ? 'Simuladores' : 'Emuladores', devices: devices.filter(device => !device.physical) },
].filter(group => group.devices.length);
