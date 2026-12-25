import { access, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { expandForSpawn } from '../../../../shared/domain/sessions/pipeline.mjs';
import { inside, privateDirectory } from '../../../../shared/files/owned-paths.mjs';
import { dataDir } from '../../../../shared/files/paths.mjs';
import { windowsChildEnv } from '../../../../shared/process/execution/windows-env.mjs';
import { angularCliPath } from '../../../toolchain/infrastructure/web/angular-cli.mjs';
import { resolveCommand } from '../../../toolchain/infrastructure/environment/project-command.mjs';
import { GUI_PATH_DIRS } from '../../../toolchain/infrastructure/environment/toolchains.mjs';
import { argumentVariables, serverVariables } from '../../domain/server-variables.mjs';

const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const ANGULAR_NAME = /^[A-Za-z0-9_.@/-]{1,120}$/;
const TARGET_NAME = /^[A-Za-z0-9_-]{1,60}$/;
const CONFIGURATION_NAME = /^[A-Za-z0-9_.-]{1,60}$/;
const STAGE_NAME = /^[a-z][a-z0-9._-]{0,79}$/;
const READY_PATH = /^\/[\w.~%/-]*$/;
const REMOTE_NAME = /^[A-Za-z][A-Za-z0-9_-]*$/;
const REMOTE_ENTRIES = ['remoteEntry.js', 'remoteEntry.mjs'];
const PACKAGE_VERSION = /^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][A-Za-z0-9.-]+)?$/;
// No dot-segments, so the announced address is the one the server normalizes it to.
const OUTPUT_PATH = /^\/(?!\.{1,2}(?:\/|$))(?!.*\/\.{1,2}(?:\/|$))(?!.*%2[eE])[A-Za-z0-9_.~%/-]{0,255}$/;
/** What the Runner sets for the server's process; the project's variables never replace it. */
const PROTECTED_ENV = new Set(['PATH', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'XDG_CACHE_HOME', 'MR_MFE_GUARDIAN', 'ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'NODE_PATH', 'NODE_TLS_REJECT_UNAUTHORIZED']);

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
