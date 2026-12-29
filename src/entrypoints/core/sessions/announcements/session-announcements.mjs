import { createBatteryNotice } from '../../../../contexts/devices/application/connection/battery-notice.mjs';
import { androidBattery, iosBattery } from '../../../../contexts/devices/domain/control/battery/battery.mjs';
import { adbRunner } from '../../../../contexts/devices/infrastructure/android/adb/adb-devices.mjs';
import { isPhysicalIos } from '../../../../contexts/devices/infrastructure/ios/device/devicectl/physical-iphone.mjs';
import { isRunning } from '../../../../shared/domain/sessions/states/session-states.mjs';

/** What a change in a session sets off: the battery watch, the release of everything it held and the news to the window. */
export function createSessionAnnouncer(core, { sessionOf }) {
  const battery = createBatteryNotice({ tell: (sessionId, text) => void core.notes.noticeInSession(sessionId, 'DEVICE_BATTERY_LOW', text), read: async sessionId => {
    const { platform, device } = sessionOf(sessionId) ?? {};
    if (platform === 'android' && device?.id && !device.id.startsWith('emulator-')) return androidBattery(String(await adbRunner(device.id)(['shell', 'dumpsys', 'battery'])));
    // Only an agent already open is asked: the battery is never a reason to open it on the phone.
    if (platform === 'ios' && isPhysicalIos(device?.id) && (core.iphoneAgent.tunnels.has(sessionId) || core.control.engaged.has(sessionId))) return iosBattery(await (await core.iphoneAgent.sessionWda.get(sessionId)?.wda.ready())?.battery());
    return undefined;
  } });
  const emitSession = payload => {
    if (isRunning(payload)) void battery.check(payload.id);
    else if (payload?.state) battery.forget(payload.id);
    core.disk.estimates.clear();
    if (payload?.state === 'STOPPED') void core.disk.cleanAutomatically();
    if (['STOPPING', 'STOPPED', 'FAILED'].includes(payload?.state)) { void core.control.releasePrepared(payload.id)?.catch(() => {}); core.iphoneAgent.sessionWda.delete(payload.id); core.iphoneAgent.tunnels.delete(payload.id); core.control.engaged.delete(payload.id); core.control.agentChoice.delete(payload.id); core.control.hand.forget(payload.id); core.adapters.mirrors.delete(payload.id); core.logs.origins.delete(payload.id); }
    if (payload?.state && !isRunning(payload)) { core.screens.wantedScreens.delete(payload.id); core.screens.stopScreen(payload.id); void core.control.controls.drop(payload.id); void core.inspection.inspector.close(payload.id).catch(() => {}); core.inspection.watchedPages.get(payload.id)?.(); core.inspection.watchedPages.delete(payload.id); }
    core.window.emit('session.changed', payload);
  };

  return { battery, emitSession };
}
