// IPC timeouts: 10 min for prune, freeze and a video that comes from the phone; 5 min for planning and inspection;
// 2 min for doctor, catalog, config import, update check the models a new virtual device offers and pairing a phone; 3 min to create one; 10 min to restart an emulator with or without a window, to start the app over and to close its window; all other channels: 30 s. update.apply answers at once (its outcome is an event).
/** How long a call to the Runner core may take before the caller gives up (a timeout does not cancel core work). One table for the window and for the MCP. */
export const timeouts = { 'cache.prune': 600000, 'cache.estimate': 300000, 'session.record': 600000,
  'projects.inspect': 300000, 'projects.draft': 300000, 'session.plan': 300000, 'session.rerun': 300000, 'session.relink': 300000,
  'doctor.run': 120000, 'catalog.add': 120000, 'devices.models': 120000, 'devices.create': 180000, 'devices.pair': 120000, 'device.openOutside': 600000, 'device.closeOutside': 600000, 'device.restartDevice': 600000, 'device.startOver': 600000,
  'update.check': 120000 };
