import { useEffect, useState } from 'react';
import { automaticDevice } from '../../../../../../src/contexts/devices/domain/identity/virtual/automatic-device.mjs';
import { lastChoice } from '../../../../shared/memory/model/last-choice';
import { invoke } from '../../../../shared/runner/model/runner';
import { watchDevices } from '../../../../shared/devices/model/device-watch';
import { isNative } from '../../choice/model/session-choice';
import type { SessionChoice } from '../../choice/hooks/use-session-choice';
import type { Device } from '../../choice/types/session-choice.types';
import type { DeviceReading } from '../types/target-devices.types';

/**
 * Native targets: running devices first, then emulators/simulators the Runner can boot. The list is read again when a phone is plugged in or out,
 * the device the person picked last for this project and platform is picked again when it is there,
 * and a chosen device that is no longer listed stays chosen (shown as unavailable; the plan blocks with its cause): the Runner never swaps it for another.
 */
export function useTargetDevices({ active, choice: { selection: { repositoryId, platform, device: chosen, androidUser }, changeField } }: { active: boolean; choice: SessionChoice }) {
  const [read, setRead] = useState<DeviceReading | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => watchDevices(() => setTick(value => value + 1), platform), [platform]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: tick e active são os gatilhos da releitura.
  useEffect(() => {
    if (!isNative(platform) || !active) return;
    let live = true;
    invoke('devices.list', { platform }).then(
      list => { if (live) setRead({ platform, devices: Array.isArray(list) ? list as Device[] : [], failed: false }); },
      error => { if (live) setRead({ platform, devices: [], failed: true, error }); });
    return () => { live = false; };
  }, [platform, active, tick]);

  // The list belongs to one platform: another one starts empty.
  const { devices, failed, error }: Omit<DeviceReading, 'platform' | 'devices'> & { devices: Device[] | null } = read?.platform === platform ? read : { devices: null, failed: false };
  const native = isNative(platform);
  const last = native && !chosen ? lastChoice(repositoryId).devices?.[platform] ?? '' : '';
  const lastThere = Boolean(last && devices?.some(device => device.id === last));
  // biome-ignore lint/correctness/useExhaustiveDependencies: changeField é da mesma escolha em todo render.
  useEffect(() => { if (lastThere) changeField('device', last); }, [lastThere, last]);
  // The device the Runner will use: the chosen one, else the automatic one.
  const listed = devices?.find(device => device.id === chosen);
  const used = native ? listed ?? (chosen ? undefined : automaticDevice(devices ?? [])) : undefined;
  const hasWorkProfile = platform === 'android' && Boolean(used?.profiles?.some(profile => profile.kind === 'work'));
  return { devices, failed, error, native,
    /** The device of last time is still being looked for: starting now would go to another one. */
    settling: Boolean(last) && !failed && (devices === null || lastThere),
    used, listed, none: native && !failed && devices?.length === 0, hasWorkProfile,
    androidUser: hasWorkProfile ? androidUser || 'personal' : '', 
    /** After a failure the list goes back to being looked for: the person sees that it was tried again. */
    reread: () => { setRead(current => current?.failed ? null : current); setTick(value => value + 1); } };
}
export type TargetDevices = ReturnType<typeof useTargetDevices>;
