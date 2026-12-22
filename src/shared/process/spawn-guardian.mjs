import { spawn } from './child.mjs';
import { resolveEngineEntry } from '../../contexts/build/infrastructure/engine-entry.mjs';

/** Starts the process guardian with the given Node binary (never the app's own executable) and an IPC channel. */
export async function spawnGuardian({ nodePath, cwd, env }) {
  const entry = await resolveEngineEntry(new URL('../../contexts/build/infrastructure/angular-mfe-web.mjs', import.meta.url));
  return spawn(nodePath, [entry], { cwd, env: { ...env, MR_MFE_GUARDIAN: '1' }, shell: false, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
}
