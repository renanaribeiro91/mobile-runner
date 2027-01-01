const { contextBridge, ipcRenderer, webUtils } = require('electron');
// Duplicated for sandboxed preload; tests/unit/electron/ipc/channels/ipc-channels.test.mjs verifies parity.
const channels = new Set([ 'doctor.run', 'session.capture', 'session.record', 'session.evidence', 'session.request', 'session.requestSave', 'prerequisites.catalog', 'doctor.install', 'doctor.updates', 'catalog.list', 'catalog.add', 'catalog.remove', 'contract.read', 'contract.save', 'projects.inspect', 'projects.draft', 'session.plan', 'session.start', 'session.stop', 'session.remove', 'session.verify', 'session.share', 'session.list', 'logs.query', 'secrets.set', 'secrets.status', 'secrets.importEnv', 'secrets.exportEnv', 'secrets.reveal',  'settings.get', 'settings.set', 'cache.prune', 'cache.estimate', 'devices.list', 'devices.models', 'devices.create', 'devices.delete', 'device.openOutside', 'device.closeOutside', 'device.restartDevice', 'device.startOver', 'artifact.reveal', 'artifact.screenshot', 'mirror.phones', 'mirror.expect', 'mirror.forget', 'devices.pair', 'devices.nearby', 'task.done', 'device.stream', 'device.act', 'device.touch', 'device.powerOff', 'recording.check', 'recording.append', 'recording.save', 'session.rerun', 'session.relink', 'session.linkable', 'session.options', 'update.check', 'update.prepare', 'update.apply', 'agents.status', 'agents.connect', 'agents.disconnect', 'agents.access', 'agents.grant', 'agents.watch', 'agents.activity', 'copiloto.status', 'copiloto.install', 'copiloto.remove', 'files.pick', 'files.reveal', 'process.stopPortOwner', 'git.branches', 'device.capabilities', 'device.agentControl', 'device.approve', 'device.viewport', 'device.operate', 'inspector.open', 'inspector.close', 'inspector.storage', 'inspector.performance', 'inspector.store', 'install.check', 'install.match', 'session.match', 'install.run', 'install.list', 'install.cancel', 'install.remove', 'devices.watch', 'device.view', 'session.page', 'session.navigate', 'inspector.pick', 'device.location', 'inspector.pause', 'app.relaunch']);
// Every open screen listens for its own events: past ten is normal here, not a leak.
ipcRenderer.setMaxListeners(0);
contextBridge.exposeInMainWorld('runner', {
  pathOf: file => webUtils.getPathForFile(file),
  invoke: (channel, payload) => channels.has(channel) ? ipcRenderer.invoke(channel, payload) : Promise.reject(new Error('ARGUMENT_INVALID')),
  on: callback => {
    const handler = (_event, message) => callback(message);
    ipcRenderer.on('runner:event', handler);
    return () => ipcRenderer.off('runner:event', handler);
  },
});
