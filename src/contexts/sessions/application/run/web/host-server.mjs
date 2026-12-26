import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { resolveProjectRun } from '../../../../projects/domain/run/project-run.mjs';

/** The web server a Live Reload app loads from: which one this environment has, and its start beside the app's build. */
export function createHostServer({ launchDevServer, runProfileResolver, startSourceSync }) {
  /** How the app's web server starts in this environment; null when there is none. */
  async function hostProfile(intent, context) {
    // Same rule as the planner: the contract's Web entry for this environment; only a project with no contract falls back to its own `npm start`.
    const webSelection = { platform: 'web', stage: intent.stage, variant: intent.variant };
    const profile = runProfileResolver(context.repository, webSelection,
      resolveProjectRun(context.projectContract, { environment: intent.stage, variant: intent.variant, platform: 'web' }).profile,
      await readFile(path.join(context.workspace, 'package.json'), 'utf8').catch(() => null), { contract: Boolean(context.projectContract) });
    return profile?.command ? profile : null;
  }

  /** The dev server of a Live Reload app: its port as soon as it is reserved, and `serving` settles when it answers or fails. */
  async function startHostServer(entry, intent, webProfile, context) {
    await startSourceSync(entry, intent, context);
    entry.hostLaunch = { intent, profile: webProfile, context };
    // The server's port is known once reserved: the route and the build need only that, so they go on while the server compiles.
    let reserved;
    const reservedPort = new Promise((resolve, reject) => { reserved = { resolve, reject }; });
    entry.serverAbort = new AbortController();
    const serving = launchDevServer(entry, intent, webProfile, context, { onReserved: reserved.resolve, background: true, signal: AbortSignal.any([entry.controller.signal, entry.serverAbort.signal]) })
      .then(async launched => {
        requireCondition(launched.port === await reservedPort, 'MFE_START_FAILED');
        entry.process = launched; // A later failure must stop the dev server too.
        return launched;
      });
    entry.serving = serving;
    serving.catch(reserved.reject);
    return { serving, port: await reservedPort };
  }

  return { hostProfile, startHostServer };
}
