import { createAgentRequests } from './agent-requests.mjs';
import { createAppInspection } from './app-inspection.mjs';
import { createAppPages } from './app-pages.mjs';
import { createControlAdapters } from './control-adapters.mjs';
import { createCoreLife } from './core-life.mjs';
import { createDeviceScreens } from './device-screens.mjs';
import { createDiskUpkeep } from './disk-upkeep.mjs';
import { createIphoneAgent } from './iphone-agent.mjs';
import { createKnownScreens } from './known-screens.mjs';
import { createPhoneMirroring } from './phone-mirroring.mjs';
import { createProjectServices } from './project-services.mjs';
import { createRecordings } from './recordings.mjs';
import { createRequestHandler } from './request-handler.mjs';
import { createRunnerUpdate } from './runner-update.mjs';
import { createSessionControl } from './session-control.mjs';
import { createSessionLogs } from './session-logs.mjs';
import { createSessionNotes } from './session-notes.mjs';
import { createSessionServices } from './session-services.mjs';
import { createToolInstalls } from './tool-installs.mjs';
import { createWindowBridges } from './window-bridges.mjs';

/** Puts the services of the core together. They call each other through `core` when something happens, never while being created, except for the ones created above them. */
export function createCore() {
  const core = {};
  core.handleRequest = createRequestHandler(core);
  core.window = createWindowBridges();
  core.notes = createSessionNotes(core);
  core.projects = createProjectServices(core);
  core.tools = createToolInstalls(core);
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
