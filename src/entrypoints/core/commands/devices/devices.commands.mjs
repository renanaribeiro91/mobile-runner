import { viewOf } from '../../../../contexts/devices/domain/identity/view/device-view.mjs';
import { pairAndroid } from '../../../../contexts/devices/infrastructure/android/wireless/adb-pairing.mjs';
import { wirelessStep } from '../../../../contexts/devices/infrastructure/android/wireless/adb-wireless.mjs';
import { listTargets } from '../../../../contexts/devices/infrastructure/inventory/list/device-targets.mjs';
import { captureScreen } from '../../../../contexts/devices/infrastructure/screen/capture/screen-capture.mjs';
import { createVirtualDevice, deleteVirtualDevice } from '../../../../contexts/devices/infrastructure/inventory/virtual/virtual-devices.mjs';
import { virtualDeviceChoices } from '../../../../contexts/devices/infrastructure/inventory/virtual/virtual-device-choices.mjs';
import { androidTool } from '../../../../contexts/toolchain/infrastructure/android/android-sdk.mjs';
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';

/** The devices of this machine, and the phones on the Mirroring tab. */
export const devicesCommands = core => ({
  'devices.list': async payload => (await listTargets(payload.platform)).map(device => ({ ...device, view: viewOf({ platform: payload.platform, state: device.state, physical: device.physical }) })),
  // A device's screen with no session: the device is read from the list again (never from the window's say) and offers the screen only when its adapter does.
  'device.view': async payload => {
    const target = (await listTargets(payload.platform)).find(device => device.id === payload.device);
    const view = target ? viewOf({ platform: payload.platform, state: target.state, physical: target.physical }) : { available: false, reason: 'O aparelho não aparece mais na lista.' };
    if (!view.available) throw new RunnerError('VIEW_UNAVAILABLE', { reason: view.reason });
    return { dataUrl: `data:image/png;base64,${(await captureScreen(payload.platform, payload.device)).toString('base64')}` };
  },
  'devices.nearby': async () => ({ step: wirelessStep(await androidTool('adb')) }),
  'devices.pair': payload => pairAndroid(payload.code),
  'devices.boot': payload => core.sessions.coordinator.bootDevice(payload.platform, payload.device),
  'devices.models': payload => virtualDeviceChoices(payload.platform),
  'devices.create': payload => createVirtualDevice(payload.platform, { model: payload.model, system: payload.system }),
  'devices.delete': payload => deleteVirtualDevice(payload.platform, payload.device),
  // The device comes from the live session, never from the renderer. An emulator that restarts ends its screen stream by itself; the window connects again when it answers.
  'device.openOutside': payload => core.sessions.coordinator.openDeviceOutside(payload.sessionId, { restart: payload.restart }),
  'device.closeOutside': payload => core.sessions.coordinator.closeDeviceOutside(payload.sessionId, { restart: payload.restart }),
  'device.restartDevice': payload => core.sessions.coordinator.restartDevice(payload.sessionId),
  'device.startOver': async (payload, { by }) => {
    if (by === 'agent') core.window.actionApprovals.require(`start_over:${payload.sessionId}`, payload.confirm, { op: 'start_over', sessionId: payload.sessionId, ...(core.sessions.coordinator.get(payload.sessionId)?.device?.name ? { device: core.sessions.coordinator.get(payload.sessionId).device.name } : {}) });
    return core.sessions.coordinator.startOver(payload.sessionId);
  },
  'mirror.phones': payload => core.mirror.phones(payload),
  'mirror.forget': async ({ deviceId }) => { await core.mirror.phoneMirror.forget(deviceId); return { forgotten: true }; },
  'mirror.expect': async ({ on }) => { core.mirror.expect(on); return { expecting: on }; },
  'mirror.control': payload => core.mirror.phoneMirror.control(payload),
});
