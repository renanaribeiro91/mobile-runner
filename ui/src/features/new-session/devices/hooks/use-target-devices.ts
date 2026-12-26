import { useEffect, useState } from 'react';
import { invoke } from '../../../../shared/runner/model/runner';
import { watchDevices } from '../../../../shared/devices/model/device-watch';
import { isNative } from '../../choice/model/session-choice';
import type { Device, Selection } from '../../choice/types/session-choice.types';
import type { DeviceReading } from '../types/target-devices.types';

/**
 * Native targets: running devices first, then emulators/simulators the Runner can boot. The list is read again when a phone is plugged in or out,
 * and a chosen device that is no longer listed stays chosen (shown as unavailable; the plan blocks with its cause): the Runner never swaps it for another.
 */
export function useTargetDevices({ active, selection: { platform, device: chosen, androidUser } }: { active: boolean; selection: Selection }) {
  const [read, setRead] = useState<DeviceReading | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => watchDevices(() => setTick(value => value + 1), platform), [platform]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: tick e active são os gatilhos da releitura.
  useEffect(() => {
    if (!isNative(platform) || !active) return;
    let live = true;
    invoke('devices.list', { platform }).then(
      list => { if (live) setRead({ platform, devices: Array.isArray(list) ? list as Device[] : [], failed: false }); },
      () => { if (live) setRead({ platform, devices: [], failed: true }); });
    return () => { live = false; };
  }, [platform, active, tick]);

  // The list belongs to one platform: another one starts empty.
  const { devices, failed } = read?.platform === platform ? read : { devices: null, failed: false };
  const native = isNative(platform);
  // The device the Runner will use: the chosen one, else the first running emulator or simulator.
  const listed = devices?.find(device => device.id === chosen);
  const used = native ? listed ?? (chosen ? undefined : devices?.find(device => device.state === 'ATTACHED' && !device.physical)) : undefined;
  const hasWorkProfile = platform === 'android' && Boolean(used?.profiles?.some(profile => profile.kind === 'work'));
  return { devices, failed, native, used, listed, none: native && !failed && devices?.length === 0, hasWorkProfile,
    androidUser: hasWorkProfile ? androidUser || 'personal' : '', reread: () => setTick(value => value + 1) };
}
export type TargetDevices = ReturnType<typeof useTargetDevices>;
