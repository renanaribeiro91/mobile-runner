import { createSimulatorScreens } from '../../../contexts/devices/infrastructure/ios/simulator/screen/simulator-screen.mjs';
import { createAgentRequests } from '../requests/agent-requests.mjs';
import { createAppInspection } from '../sessions/inspection/app-inspection.mjs';
import { createAppPages } from '../sessions/inspection/app-pages.mjs';
import { createControlAdapters } from '../devices/adapters/control-adapters.mjs';
import { createCoreLife } from './core-life.mjs';
import { createDeviceScreens } from '../devices/screens/device-screens.mjs';
import { createDiskUpkeep } from '../machine/disk-upkeep.mjs';
import { createIphoneAgent } from '../devices/iphone/iphone-agent.mjs';
import { createKnownScreens } from '../devices/screens/known-screens.mjs';
import { createPhoneMirroring } from '../devices/mirroring/phone-mirroring.mjs';
import { createProjectServices } from '../machine/project-services.mjs';
import { createRecordings } from '../sessions/recording/recordings.mjs';
import { createRequestHandler } from '../requests/request-handler.mjs';
import { createRunnerUpdate } from '../machine/runner-update.mjs';
import { createSessionControl } from '../sessions/control/channel/session-control.mjs';
import { createSessionLogs } from '../sessions/logs/session-logs.mjs';
import { createSessionNotes } from '../sessions/announcements/session-notes.mjs';
import { createSessionServices } from '../sessions/services/session-services.mjs';
import { createToolInstalls } from '../machine/tool-installs.mjs';
import { createWindowBridges } from './window-bridges.mjs';

/** Puts the services of the core together. They call each other through `core` when something happens, never while being created, except for the ones created above them. */
export function createCore() {
  const core = {};
  core.handleRequest = createRequestHandler(core);
  core.window = createWindowBridges();
  core.notes = createSessionNotes(core);
  core.projects = createProjectServices(core);
  core.tools = createToolInstalls(core);
  core.simulators = createSimulatorScreens();
  core.iphoneAgent = createIphoneAgent(core);
  core.adapters = createControlAdapters(core);
  core.known = createKnownScreens(core);
  core.control = createSessionControl(core);
  core.screens = createDeviceScreens(core);
  core.mirror = createPhoneMirroring(core);
  core.pages = createAppPages(core);
  core.inspection = createAppInspection(core);
  core.recordings = createRecordings(core);
  core.logs = createSessionLogs(core);
  core.disk = createDiskUpkeep(core);
  core.sessions = createSessionServices(core);
  core.updates = createRunnerUpdate(core);
  core.agents = createAgentRequests(core);
  core.life = createCoreLife(core);
  return core;
}
