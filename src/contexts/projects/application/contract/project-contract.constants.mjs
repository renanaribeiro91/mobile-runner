/**
 * The project's own contract (docs/referencia/contrato-do-projeto.md): which package.json scripts run in each
 * environment, variant and platform. Pure functions over the file text, so Plan and Start apply the same rule.
 */
export const PROJECT_CONTRACT_FILE = '.mobile-runner.json';
export { PLATFORMS } from '../../domain/project-run.constants.mjs';
/** Names an argument may use as ${NAME}: only on the Web start script. */
export const RUNNER_ARGUMENT_VARIABLES = Object.freeze(['PORT', 'HOST']);
export const SYSTEM_VARIABLES = new Set(['PATH', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'XDG_CACHE_HOME', 'CI', 'NG_CLI_ANALYTICS', 'WATCHPACK_POLLING', 'ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'NODE_PATH', 'NODE_TLS_REJECT_UNAUTHORIZED']);
