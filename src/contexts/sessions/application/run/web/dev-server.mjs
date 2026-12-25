import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { commandText, expandArguments, expandForSpawn, hasFixedPort } from '../../../../../shared/domain/sessions/pipeline.mjs';
import { processIdentity } from '../../../../../shared/files/runner-lock.mjs';
import { portReleased } from '../../../../../shared/process/ports/port-wait.mjs';
import { argumentVariables, serverVariables } from '../../../../build/domain/server-variables.mjs';
import { isPhysicalIos } from '../../../../devices/infrastructure/ios/device/devicectl.mjs';
import { providedOutput } from '../../../../projects/application/contract/project-contract.mjs';
import { runProjectSteps } from '../../../../projects/application/execution/project-steps.mjs';
import { resolveProjectRun } from '../../../../projects/domain/project-run.mjs';
import { seconds } from '../../../domain/elapsed.mjs';
import { isRunning } from '../../../../../shared/domain/sessions/session-states.mjs';

export const expandedSteps = (profile, variables) => profile?.steps?.map(argv => expandForSpawn(argv, variables));

/** Whether the dev server can start while the device still turns on: not when the address of a linked project goes into its variables, nor on an iPhone, which may run packaged. */
export const serverBeforeDevice = (entry, intent) => !entry.install && !entry.linked.length && (intent.platform === 'android' || Boolean(intent.device) && !isPhysicalIos(intent.device));

/** The app's web server: started, restarted on the same port, watched. */
export function createDevServer({ adapter, failRunning, persist, phase, portConflict, reservePort, root, runProfileResolver, startSourceSync }) {
  /** Stops this session's server and starts it again on the same port, after `change(context)` adjusted what it is started with (a link's address). */
  async function restartDevServer(entry, change) {
    const signal = entry.controller.signal;
    const { intent, profile, context } = entry.hostLaunch;
    // A native session's `process` is the app plus the server (it stops `devServer`): only the server is replaced there.
    const holder = entry.devServer ? 'devServer' : 'process';
    const old = entry[holder];
    old.superseded = true;
    const stopped = await old.stop();
    requireCondition(stopped?.status !== 'FAILED', 'PROCESS_STOP_FAILED');
    entry[holder] = null;
    await change(context);
    signal.throwIfAborted();
    const launched = await launchDevServer(entry, intent, profile, context, { samePort: old.port });
    entry[holder] = launched;
    signal.throwIfAborted();
    requireCondition(['REMOTE_HTTP_READY', 'HTTP_READY'].includes(launched.readiness) && typeof launched.stop === 'function' && launched.completed && typeof launched.completed.then === 'function', 'MFE_START_FAILED');
    failOnExit(entry, launched);
    return launched;
  }

  // A dev server that exits on its own fails the session and frees everything it held. One replaced by a link switch exits on purpose.
  function failOnExit(entry, launched) {
    launched.completed.then(result => {
      if (entry.stopRequested || entry.closing || launched.superseded) return;
      // Still starting (the app builds while its server runs): the start fails with the cause where it next checks, instead of reaching RUNNING without an app.
      if (entry.state.state === 'STARTING') { entry.devServerExited = true; return; }
      if (!isRunning(entry.state)) return;
      failRunning(entry, Boolean(result?.cleanupFailed), 'MFE_PROCESS_EXITED');
    }).catch(() => {});
  }

  async function launchDevServer(entry, intent, runProfile, { workspace, node, env, repository, projectContract }, { samePort, onReserved, background = false, signal = entry.controller.signal } = {}) {
    const declared = samePort ?? runProfile?.port ?? repository.manifest.devServer?.port;
    const fixed = Boolean(samePort) || hasFixedPort(runProfile?.command);
    try { entry.reservation = await reservePort(declared, { fixed }); }
    catch (error) {
      if (!fixed || error.code !== 'PORT_IN_USE') throw error;
      const conflict = await portConflict(root, declared);
      if (conflict.releaseMs && await portReleased(declared, { waitMs: conflict.releaseMs, signal })) entry.reservation = await reservePort(declared, { fixed });
      else throw new RunnerError('PORT_IN_USE', { port: declared, conflict: conflict.message });
    }
    signal.throwIfAborted();
    onReserved?.(entry.reservation.port);
    // Recorded before anything is spawned: a crash from here on leaves a session that may own processes.
    entry.state = { ...entry.state, ownsProcesses: true };
    await persist(entry);
    const variables = runProfile ? { ...env, ...serverVariables(entry.reservation.port) } : env;
    const expansion = runProfile ? { ...variables, ...argumentVariables(entry.reservation.port) } : variables;
    await runProjectSteps({ steps: expandedSteps(runProfile, expansion), workspace, sessionRoot: entry.root, node, env: variables, signal,
      log: (severity, code, message, extra) => phase(entry, code, message, severity, extra) });
    const since = Date.now();
    // Beside the app's build the server is not a step of its own: the build's time would be told as the server's.
    await phase(entry, background ? 'SERVER_STARTING' : 'PHASE_SERVER', runProfile ? `Executando: ${commandText(expandArguments(runProfile.command, expansion))}` : 'Iniciando o servidor de desenvolvimento.');
    const launched = await adapter({ manifest: repository.manifest, sessionRoot: entry.root,
      workspace, nodePath: node.nodePath, npmCliPath: node.npmCliPath, stage: intent.stage,
      ...(runProfile ? { command: runProfile.command } : {}),
      ...(runProfile && providedOutput(projectContract) ? { outputPath: providedOutput(projectContract).path } : {}),
      port: entry.reservation.port, portReservation: entry.reservation,
      // A cold Angular compile of a real MFE takes minutes: it waits as long as it keeps writing; 10 minutes of silence (never less than the old 5-minute total) or 60 minutes in all ends it.
      env: variables, signal, idleMs: 600000,
      onSpawned: async ({ guardianPid }) => {
        entry.spawned = true;
        const guardianStartedAt = await processIdentity(guardianPid).catch(() => null);
        if (!guardianStartedAt) return;
        entry.state = { ...entry.state, processOwner: { guardianPid, guardianStartedAt } };
        await persist(entry);
      },
      onStarted: async ({ pid, guardianPid }) => {
        const [startedAt, guardianStartedAt] = await Promise.all([
          processIdentity(pid), processIdentity(guardianPid),
        ]);
        requireCondition(startedAt && guardianStartedAt, 'PROCESS_OWNERSHIP_UNVERIFIED');
        entry.state = { ...entry.state, processOwner: { pid, startedAt, guardianPid, guardianStartedAt } };
        await persist(entry);
      },
    });
    if (background) await phase(entry, 'SERVER_READY', `O servidor do app ficou pronto em ${seconds(since)}.`);
    return launched;
  }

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

  return { restartDevServer, failOnExit, launchDevServer, hostProfile, startHostServer };
}
