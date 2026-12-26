import path from 'node:path';

/** Apps installed on a device, with no session. */
export const installsCommands = core => ({
  'install.check': payload => core.sessions.installer.check(payload),
  'install.match': payload => core.sessions.installer.match(payload.intent ? { intent: payload.intent } : { path: payload.path, device: payload.device, androidUser: payload.androidUser }),
  'install.list': async payload => ({ operations: (await core.sessions.installer.list()).filter(item => !payload?.operationId || item.id === payload.operationId) }),
  'install.cancel': async payload => ({ operation: await core.sessions.installer.cancel(payload.operationId) }),
  'install.remove': payload => core.sessions.installer.remove(payload.operationIds),
  'install.run': async (payload, { by }) => {
    // A file an agent names is the person's to allow: an app lands on the device only with the code they granted in the window.
    if (by === 'agent' && payload.path) core.window.actionApprovals.require(`install_file:${payload.device}:${payload.path}`, payload.confirm, { op: 'install_file', app: path.basename(payload.path), device: payload.device });
    const operation = await core.sessions.installer.create(payload.intent ? { intent: payload.intent } : { path: payload.path, device: payload.device, androidUser: payload.androidUser });
    return { operationId: operation.id, operation };
  },
});
