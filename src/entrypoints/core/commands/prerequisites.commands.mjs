import { execute } from '../../cli/execute.mjs';

/** What the machine needs: checked and installed. */
export const prerequisitesCommands = core => ({
  'doctor.run': payload => execute('doctor', payload, { secretBridge: core.window.secretBridge }),
  'prerequisites.catalog': async () => ({ prerequisites: await import('../../../contexts/prerequisites/application/prerequisite-catalog.mjs').then(({ prerequisiteCatalog, prerequisiteLink }) => prerequisiteCatalog.map(item => ({ ...item, installId: prerequisiteLink(item).installId }))) }),
  'doctor.install': (payload, { by }) => core.tools.install(payload, by),
});
