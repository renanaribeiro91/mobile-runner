import { createDeviceControl } from '../../../../../contexts/devices/application/session/control/device-control.mjs';
import { createControlRegistry } from '../../../../../contexts/devices/application/session/control/device-controls.mjs';
import { isPhysicalIos } from '../../../../../contexts/devices/infrastructure/ios/device/devicectl/physical-iphone.mjs';

/** What the agent sees and does on a live session's device; one queue and one set of element refs per session. */
export function createControlOpenings(core) {
  return createControlRegistry({ open: (sessionId, refs) => {
    const session = core.sessions.coordinator.get(sessionId), live = session.readyDevice && !session.device?.id ? core.control.seenDevice(sessionId) : session;
    const adapters = live.platform === 'web' ? core.adapters.webAdapters(sessionId)
      : live.platform === 'android' && live.device?.id ? core.adapters.androidAdapters(sessionId, live.device.id)
      : live.platform === 'ios' && live.device?.id ? (isPhysicalIos(live.device.id) ? core.adapters.physicalIosAdapters(sessionId, live.device.id, live.artifact?.appId) : core.adapters.iosSimulatorAdapters(sessionId, live.device.id, live.artifact?.appId)) : {};
    // A destructive op the agent asks for reaches the person here; only their answer (`device.approve`) lets it run.
    const ask = request => core.window.emit('device.confirmation', { sessionId, ...request, ...(live.device?.name ? { device: live.device.name } : {}) });
    return { close: () => adapters.close?.(), screen: adapters.screen, warm: adapters.warm, control: createDeviceControl({ platform: live.platform, refs, notices: () => core.known.noticesOf(sessionId), log: event => core.notes.activityLog(sessionId, event), ask, ...adapters }) };
  } });
}
