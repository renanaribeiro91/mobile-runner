// @ts-check
import path from 'node:path';

// Development injection is used by local Vite/IPC tests. Shipped apps load only shipped code.
export function runtimeOptions({ packaged, root, env = process.env }) {
  return {
    coreEntry: !packaged && env.MR_CORE_ENTRY ? env.MR_CORE_ENTRY : path.join(root, 'src/entrypoints/core/lifecycle/server.mjs'),
    devServerUrl: !packaged ? env.VITE_DEV_SERVER_URL : undefined,
  };
}
