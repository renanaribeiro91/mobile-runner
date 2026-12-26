import { nativeCapabilities } from '../../../contexts/build/infrastructure/native/capacitor/capabilities.mjs';
import { pruneCache } from '../../../contexts/housekeeping/application/cache/cache-prune.mjs';
import { doctorHost } from '../../../contexts/prerequisites/application/checks/doctor.mjs';
import { inspectGitSource } from '../../../contexts/source/infrastructure/git/sources/git-sources.mjs';
import { installNodeRuntime } from '../../../contexts/toolchain/infrastructure/node/download/node-install.mjs';
import { requireCondition } from '../../../shared/domain/errors/errors.mjs';
import { sourceRoots } from '../arguments/arguments.mjs';

export async function installNodeFromCli(options, { install = installNodeRuntime, signal } = {}) {
  const match = /^node@(\d+\.\d+\.\d+)$/.exec(options.install ?? '');
  requireCondition(match, 'ARGUMENT_INVALID');
  requireCondition(options.yes === true, 'NODE_RUNTIME_MISSING', { version: match[1] });
  try { await install(match[1], { signal }); }
  catch (error) { if (signal?.aborted) return { id: 'node', version: match[1], status: 'CANCELLED' }; throw error; }
  return { id: 'node', version: match[1], status: 'INSTALLED' };
}

/** The machine: its tools and the space the Runner takes. */
export const machineCommands = {
  'cache.prune': options => pruneCache({ groups: options.groups?.split(','), dryRun: options['dry-run'] === true, maxAgeDays: options['max-age-days'] === undefined ? null : Number(options['max-age-days']) }),
  doctor: async (options, { signal, secretBridge }) => {
    if (options.install !== undefined) return installNodeFromCli(options, { signal });
    const workspaces = await Promise.all(Object.entries(sourceRoots(options)).map(async ([id, root]) =>
      ({ id, gitSource: await inspectGitSource(id, root, options).catch(() => ({ status: 'UNAVAILABLE' })) })));
    return { status: 'INSPECTED', execution: 'NOT_RUN', workspaces, prerequisites: await doctorHost({ secretBridge }), native: await nativeCapabilities() };
  },
};
