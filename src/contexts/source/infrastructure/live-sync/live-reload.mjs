import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { isRunnerEndpointUrl } from '../../../../shared/domain/network/network-endpoint.mjs';

const CAPACITOR_RUNTIME_CONFIG = { android: 'android/app/src/main/assets/capacitor.config.json', ios: 'ios/App/App/capacitor.config.json' };

/** Points the packaged app at the session's dev server. Runs after `cap copy` and only touches the session workspace. */
export async function pointAppAtDevServer({ work, platform, url }) {
  requireCondition(isRunnerEndpointUrl(url), 'NATIVE_SERVER_OVERRIDE_UNSAFE');
  const file = path.join(work, CAPACITOR_RUNTIME_CONFIG[platform]);
  const config = JSON.parse(await readFile(file, 'utf8'));
  // iOS Capacitor only keeps in the app URLs that start with server.url; the entry link redirects to `/`, so the host must be allowed or Safari opens.
  const { hostname } = new URL(url);
  const allowNavigation = [...new Set([...(config.server?.allowNavigation ?? []), hostname, hostname.replace(/^\[(.*)\]$/, '$1')])];
  // Live Reload builds are debug builds: the app console goes to the native log, which the Runner reads without Web Inspector.
  const platformConfig = { [platform]: { ...config[platform], loggingBehavior: 'debug', webContentsDebuggingEnabled: true } };
  await writeFile(file, JSON.stringify({ ...config, ...platformConfig, server: { ...config.server, url, cleartext: true, allowNavigation } }, null, 2), { mode: 0o600 });
  await allowDevServerAccess(work, platform);
}

/** The session copy's WebView accepts DevTools / Web Inspector even when the project's own config (usually a production hardening) switched it off. Never touches the project or an installed store app. */
export async function enableWebViewDebugging(work, platform) {
  const file = path.join(work, CAPACITOR_RUNTIME_CONFIG[platform]);
  const config = JSON.parse(await readFile(file, 'utf8'));
  await writeFile(file, JSON.stringify({ ...config, [platform]: { ...config[platform], webContentsDebuggingEnabled: true } }, null, 2), { mode: 0o600 });
}

// Capacitor's `cleartext` flag is not enough: Android silently blocks HTTP unless the manifest allows it,
// and iOS asks for local-network access only when the app explains why.
export async function allowDevServerAccess(work, platform, reason = 'Live Reload do Mobile Runner') {
  const [relative, patch] = platform === 'android'
    ? ['android/app/src/main/AndroidManifest.xml', text => /android:usesCleartextTraffic\s*=/.test(text) ? text.replace(/(android:usesCleartextTraffic\s*=\s*)(["'])[^"']*\2/, '$1"true"') : text.replace('<application', '<application android:usesCleartextTraffic="true"')]
    : ['ios/App/App/Info.plist', text => /NSLocalNetworkUsageDescription/.test(text) ? text : text.replace(/<\/dict>\s*<\/plist>\s*$/, `<key>NSLocalNetworkUsageDescription</key><string>${reason}</string></dict></plist>`)];
  const file = path.join(work, relative);
  await writeFile(file, patch(await readFile(file, 'utf8')));
}
