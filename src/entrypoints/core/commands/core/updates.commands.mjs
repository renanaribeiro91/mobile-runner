/** New versions of the Runner. */
export const updatesCommands = core => ({
  'update.check': async () => {
    const updates = await import('../../../../contexts/updates/application/updates.mjs');
    return updates.checkForUpdate({ install: await updates.readInstall() });
  },
  'update.status': () => core.updates.status(),
  'update.prepare': payload => core.updates.prepare(payload),
  'update.apply': (payload, { by }) => core.updates.apply(payload, by),
});
