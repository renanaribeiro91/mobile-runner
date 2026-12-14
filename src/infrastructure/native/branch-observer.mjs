import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { requireCondition } from '../../domain/errors.mjs';
import { isRunnerEndpointUrl } from '../../domain/network-endpoint.mjs';
import { beaconScript, injectInlineScript } from '../observation/page-bootstrap.mjs';
import { allowDevServerAccess } from './live-reload.mjs';

const PUBLIC_INDEX = { android: 'android/app/src/main/assets/public/index.html', ios: 'ios/App/App/public/index.html' };
const RUNTIME_CONFIG = { android: 'android/app/src/main/assets/capacitor.config.json' };

/**
 * Adds the Runner's observer to the build copy of a packaged app (never to the project): the page reports its console, network and errors to `url` while the Runner
 * answers there and does nothing otherwise. The app stays packaged and complete; nothing in it points at the Runner except that one optional report address.
 */
export async function embedObserver({ work, platform, url }) {
  requireCondition(isRunnerEndpointUrl(url), 'NATIVE_SERVER_OVERRIDE_UNSAFE');
  const index = path.join(work, PUBLIC_INDEX[platform]);
  await writeFile(index, injectInlineScript(await readFile(index, 'utf8'), beaconScript(url)));
  if (platform === 'android') {
    const file = path.join(work, RUNTIME_CONFIG.android);
    const config = JSON.parse(await readFile(file, 'utf8'));
    await writeFile(file, JSON.stringify({ ...config, android: { ...config.android, allowMixedContent: true } }, null, 2), { mode: 0o600 });
  }
  await allowDevServerAccess(work, platform, 'Observação do app pelo Mobile Runner');
}
