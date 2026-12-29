import { access, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { expandForSpawn } from '../../../../../shared/domain/sessions/pipeline/command-arguments.mjs';
import { inside, privateDirectory } from '../../../../../shared/files/paths/owned-paths.mjs';
import { dataDir } from '../../../../../shared/files/paths/paths.mjs';
import { windowsChildEnv } from '../../../../../shared/process/execution/binary/windows-env.mjs';
import { angularCliPath } from '../../../../toolchain/infrastructure/web/angular-cli.mjs';
import { resolveCommand } from '../../../../toolchain/infrastructure/environment/login/project-command.mjs';
import { GUI_PATH_DIRS } from '../../../../toolchain/infrastructure/environment/tools/tool-search.mjs';
import { argumentVariables, serverVariables } from '../../../domain/steps/server-variables.mjs';
import { ANGULAR_NAME, CONFIGURATION_NAME } from '../../../../projects/domain/layout/angular-names.constants.mjs';
import { VARIABLE_NAME, TARGET_NAME, STAGE_NAME, READY_PATH, REMOTE_NAME, REMOTE_ENTRIES, PACKAGE_VERSION, OUTPUT_PATH, PROTECTED_ENV } from './server-request.constants.mjs';

/** A command the project declared: readiness is then plain HTTP. */
function checkCommand({ manifest, stage, readyPath, outputPath }) {
  requireCondition(manifest?.id && STAGE_NAME.test(stage) && READY_PATH.test(readyPath), 'MANIFEST_INVALID');
  requireCondition(outputPath === undefined || (typeof outputPath === 'string' && OUTPUT_PATH.test(outputPath)), 'COMMAND_INVALID');
}

/** The Angular target found in the project, which serves a remote. */
function checkAngularTarget({ manifest, stage }) {
  requireCondition(manifest?.kind === 'mfe' && manifest.adapterId === 'angular-mfe-web' &&
    ANGULAR_NAME.test(manifest.angularProject) && !manifest.angularProject.includes('..') &&
    TARGET_NAME.test(manifest.serveTarget) && Object.hasOwn(manifest.stages ?? {}, stage), 'MANIFEST_INVALID');
  const configuration = manifest.stages[stage]?.angularConfiguration;
  requireCondition(configuration === null || (typeof configuration === 'string' && CONFIGURATION_NAME.test(configuration)), 'MANIFEST_INVALID');
  requireCondition(REMOTE_ENTRIES.includes(manifest.provides?.entryArtifact) && REMOTE_NAME.test(manifest.provides?.remoteName), 'MANIFEST_INVALID');
}

export function checkServerRequest(request) {
  const { command, port, idleMs, nodePath, env } = request;
  if (command) checkCommand(request); else checkAngularTarget(request);
  requireCondition(Number.isInteger(port) && port >= 1024 && port <= 65535 && Number.isInteger(idleMs) && idleMs >= 100 && idleMs <= 600000, 'COMMAND_INVALID');
  requireCondition(typeof nodePath === 'string' && path.isAbsolute(nodePath), 'NODE_RUNTIME_MISSING');
  requireCondition(env && typeof env === 'object' && !Array.isArray(env) &&
    Object.entries(env).every(([key, value]) => VARIABLE_NAME.test(key) && !PROTECTED_ENV.has(key.toUpperCase()) &&
      typeof value === 'string' && !value.includes('\0')), 'CONFIG_INVALID');
}

/** The session's folder and the project's copy inside it, with the version its package.json declares. */
export async function serverFolders({ sessionRoot, workspace, nodePath, command }) {
  const root = await realpath(sessionRoot), work = await realpath(workspace), ownedData = await realpath(dataDir);
  requireCondition(root === path.resolve(sessionRoot) && inside(ownedData, root) && work === path.resolve(workspace) && inside(root, work), 'RUNNER_OWNERSHIP_REQUIRED');
  await access(nodePath);
  const { version } = JSON.parse(await readFile(path.join(work, 'package.json'), 'utf8'));
  requireCondition(command || (typeof version === 'string' && PACKAGE_VERSION.test(version)), 'CONTRACT_DRIFT');
  return { root, work, version };
}

/** What runs, and the addresses it answers on. */
export async function serverCommand({ manifest, stage, command, port, env, outputPath, nodePath, npmCliPath }, { root, work, version }) {
  const cliPath = () => angularCliPath(work, root);
  if (command) {
    // A declared command may bind only [::1] (Angular's default); localhost reaches either family.
    const serverUrl = `http://localhost:${port}`;
    return { ...await resolveCommand(expandForSpawn(command, { ...env, ...argumentVariables(port) }), { work, nodePath, npmCliPath, cliPath }),
      serverUrl, remoteUrl: outputPath ? `${serverUrl}${outputPath}` : undefined };
  }
  const serverUrl = `http://127.0.0.1:${port}`, configuration = manifest.stages[stage].angularConfiguration;
  const target = `${manifest.angularProject}:${manifest.serveTarget}${configuration === null ? '' : `:${configuration}`}`;
  return { file: nodePath, serverUrl, remoteUrl: `${serverUrl}/${encodeURIComponent(version)}/${manifest.provides.entryArtifact}`,
    args: [await cliPath(), 'run', target, '--host', '127.0.0.1', '--port', String(port), '--public-host', `http://localhost:${port}`,
      '--serve-path', `/${version}/`, '--headers', 'Cache-Control=no-store'] };
}

/** The process sees the session's own home and temporary folder, never the person's. */
export async function serverEnvironment({ command, port, env, nodePath }, root) {
  const home = await privateDirectory(root, 'tool-home'), tmp = await privateDirectory(root, 'tmp');
  return { ...windowsChildEnv(), USERPROFILE: home, PATH: [path.dirname(nodePath), process.env.PATH ?? '', ...GUI_PATH_DIRS].join(path.delimiter),
    HOME: home, TMPDIR: tmp, TEMP: tmp, TMP: tmp, XDG_CACHE_HOME: home, CI: 'true', NG_CLI_ANALYTICS: 'false', WATCHPACK_POLLING: '1000', ...env,
    // A declared command learns where to listen: the port the Runner reserved.
    ...(command ? serverVariables(port) : {}) };
}
