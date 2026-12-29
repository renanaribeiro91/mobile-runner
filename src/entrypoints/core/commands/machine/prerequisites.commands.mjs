import { execute } from '../../../cli/execution/execute.mjs';

/** What the machine needs: checked and installed. */
export const prerequisitesCommands = core => ({
  'doctor.run': payload => execute('doctor', payload, { secretBridge: core.window.secretBridge }),
  'doctor.updates': async payload => ({ updates: await core.tools.updates({ fresh: payload.fresh === true }) }),
  'prerequisites.catalog': async () => ({ prerequisites: await import('../../../../contexts/prerequisites/application/catalog/prerequisite-catalog.mjs').then(({ prerequisiteCatalog, prerequisiteLink }) => prerequisiteCatalog.map(item => ({ ...item, installId: prerequisiteLink(item).installId }))) }),
  'doctor.install': (payload, { by }) => core.tools.install(payload, by),
});
