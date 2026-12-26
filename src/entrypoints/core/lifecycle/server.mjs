import { withLoginEnv } from '../../../contexts/toolchain/infrastructure/environment/login/login-env.mjs';
import { createCore } from './create-core.mjs';
import { failureOf } from '../requests/request-failure.mjs';
import { dataDir } from '../../../shared/files/paths/paths.mjs';
import { createStrayErrorLog, onStrayError } from '../../../shared/process/failures/stray-errors.mjs';

const core = createCore();

// The terminal's own environment is read in the background once, so the first build or fetch finds it ready.
void withLoginEnv();

// From here on the core serves sessions: one stray failure is written down instead of ending all of them. Before this line a failure still ends it, and the window says so.
onStrayError(createStrayErrorLog({ root: dataDir, origin: 'motor' }));

process.parentPort.on('message', async ({ data }) => {
  const { secretBridge, webBridge, lanBridge } = core.window;
  if (secretBridge.receive(data) || webBridge.receive(data) || lanBridge.receive(data)) return;
  const { id, channel, payload } = data;
  try {
    process.parentPort.postMessage({ id, ok: true, result: await core.handleRequest(channel, payload) });
  } catch (error) {
    process.parentPort.postMessage({ id, ok: false, error: failureOf(error) });
  }
});
