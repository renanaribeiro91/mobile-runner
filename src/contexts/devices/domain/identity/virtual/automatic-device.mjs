// @ts-check
/** The device used when nobody picked one: the first running emulator or simulator, else the first that can be turned on. A phone is only used when picked. @template {{ state: string, physical?: boolean }} T @param {T[]} devices @returns {T | undefined} */
export function automaticDevice(devices) {
  const virtual = devices.filter(item => !item.physical);
  return virtual.find(item => item.state === 'ATTACHED') ?? virtual.find(item => item.state !== 'IMAGE_MISSING');
}
