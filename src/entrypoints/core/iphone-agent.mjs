import { createIosReverse } from '../../contexts/device-route/infrastructure/ios-reverse.mjs';
import { terminateApp } from '../../contexts/devices/infrastructure/app-launch.mjs';
import { recordAutomation } from '../../contexts/devices/infrastructure/device-evidence.mjs';
import { openDeviceStream, openNetworkPort } from '../../contexts/devices/infrastructure/device-network.mjs';
import { physicalHardware } from '../../contexts/devices/infrastructure/ios/devicectl.mjs';
import { openDevicePort } from '../../contexts/devices/infrastructure/ios/ios-device-socket.mjs';
import { chooseTeam, signingTeams } from '../../contexts/devices/infrastructure/ios/signing-team.mjs';
import { createPortForward } from '../../contexts/devices/infrastructure/ios/usbmux-forward.mjs';
import { createWdaManager } from '../../contexts/devices/infrastructure/ios/wda-manager.mjs';
import { getSettings } from '../../contexts/settings/infrastructure/settings.mjs';
import { dataDir } from '../../shared/files/paths.mjs';

/** The Runner's agent on iPhones and Simulators: who uses it, and the route of an app through it. */
export function createIphoneAgent(core) {
  // A real iPhone is driven by WebDriverAgent signed with the team of this Mac's keychain and reached over usbmux with the cable or over Wi-Fi without it; without a way to sign it, by the iPhone Mirroring window.
  const controlNotices = sessionId => (severity, code, message) => void core.notes.noticeInSession(sessionId, code, message, severity);
  /** The sessions whose app reaches this Mac through the agent on the iPhone. */
  const tunnels = new Set();
  /** Whether some session still needs the agent of this device: its control is on, its app's route goes through it, or it is opening there (or on a device not known yet) and may ask for it at once. */
  const agentInUse = device => core.mirror.phoneMirror.has(device) || core.sessions.coordinator.states().some(session => session.platform === 'ios' && (session.device?.id ?? device) === device
    && (core.control.engaged.has(session.id) || tunnels.has(session.id) || session.state === 'READY' || session.state === 'STARTING'));
  const simulatorWda = (sessionId, device) => createWdaManager({ udid: device, inUse: () => agentInUse(device), onNotice: controlNotices(sessionId) });
  const physicalWda = (sessionId, device) => { core.mirror.phoneMirror.handOver(device); return remember(sessionId, device, physicalAgent(device, { onNotice: controlNotices(sessionId), peers: () => core.sessions.coordinator.peersOf(sessionId) })); };
  /** The Runner's agent on a real iPhone: a session drives it, the mirror only looks through it. */
  const physicalAgent = (device, { onNotice = () => {}, peers = () => [] } = {}) => createWdaManager({ udid: device, inUse: () => agentInUse(device), onNotice, device: async () => {
      const hardware = await physicalHardware(device);
      const team = chooseTeam(await signingTeams(), (await getSettings()).iosSigningTeam ?? undefined);
      // The CoreDevice tunnel comes first: it reaches the phone with or without a VPN and without Local Network permission; it is read again when a connection fails (a network change renews it).
      let tunnel = hardware.tunnel;
      let renewing = false;
      const renewTunnel = () => {
        if (renewing) return;
        renewing = true;
        void physicalHardware(device).then(found => { tunnel = found.tunnel; }, () => {}).finally(() => { renewing = false; });
      };
      return { hardwareUdid: hardware.udid, arch: hardware.arch, team, bundleId: `dev.mobilerunner.wda.${team.toLowerCase()}`,
        forward: (port, announced = () => []) => createPortForward({ open: () => stream(port, announced) }), stream };
      function stream(port, announced = () => []) {
        return openDeviceStream({ usb: () => openDevicePort({ udid: hardware.udid, port }),
          network: () => openNetworkPort({ hostname: hardware.hostname, port, connect: core.window.lanBridge.connect, extra: () => [...(tunnel ? [tunnel] : []), ...announced(), ...peers()] })
            .catch(error => { if (error?.message === 'DEVICE_NOT_CONNECTED') renewTunnel(); throw error; }) });
      }
    }, terminateOnDevice: bundleId => terminateApp('ios', device, bundleId), onAutomation: (hardwareUdid, outcome) => { void recordAutomation(dataDir, hardwareUdid, outcome, Date.now(), () => core.window.emit('device.evidence', {})).catch(() => {}); } });
  // The iPhone's agent of each session, whoever created it (the control or the app's route): the route's relay lives in it.
  const sessionWda = new Map();
  const remember = (sessionId, device, wda) => { sessionWda.set(sessionId, { device, wda }); return wda; };
  /**
   * The route of a physical iPhone's app to this Mac through the relay in the session's agent (ios-reverse.mjs). The agent starts for the route even with the
   * control switch off: touch and typing stay refused by the core (IOS_CONTROL_OFF), only the tunnel uses it. Fails with why the agent could not run.
   */
  async function openIosReverse(sessionId, device, { onState = () => {} } = {}) {
    if (!sessionWda.has(sessionId)) core.control.warmControl(sessionId, 'ios', device);
    const { open } = await sessionWda.get(sessionId).wda.relay();
    tunnels.add(sessionId);
    // The control may replace the agent later (switch on, retry): the secret is always that of the session's agent now. A tunnel that falls asks for the agent
    // again (a no-op while it runs), so an agent that ended is opened anew and the tunnel comes back by itself.
    return createIosReverse({ open, token: () => sessionWda.get(sessionId)?.wda.relayToken() ?? '',
      onState: state => { if (state === 'down' && core.sessions.isLive(sessionId)) core.control.warmControl(sessionId, 'ios', device); onState(state); } });
  }

  return { simulatorWda, physicalWda, sessionWda, physicalAgent, openIosReverse, tunnels };
}
