// @ts-check
import { readFile, writeFile, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { ownedPath } from '../security/paths.mjs';
import { requireCondition } from '../../domain/errors.mjs';
import { isRunnerEndpointUrl } from '../../domain/network-endpoint.mjs';

// The Capacitor live-reload URL is staged in the runner workspace, not in
// consumer repositories. Xcode can replace the generated App.app config after
// "capacitor copy"; reconcile the packaged copy after a successful build.
export async function reconcileIosRunnerConfig({ sessionRoot, host }) {
  requireCondition(typeof host === 'string' && /^[a-z][a-z0-9._-]{0,79}$/.test(host), 'UNSUPPORTED_PROFILE');
  const sourceFile = await ownedPath(sessionRoot, `workspaces/${host}/capacitor.config.json`, { existing: true });
  const nativeFile = await ownedPath(sessionRoot, `workspaces/${host}/ios/App/App/capacitor.config.json`, { existing: true });
  const destinationFile = await ownedPath(sessionRoot,
    'artifacts/ios/Build/Products/Debug-iphonesimulator/App.app/capacitor.config.json', { existing: true });

  const source = JSON.parse(await readFile(sourceFile, 'utf8'));
  const native = JSON.parse(await readFile(nativeFile, 'utf8'));
  const packaged = JSON.parse(await readFile(destinationFile, 'utf8'));
  requireCondition(source.appId === native.appId && native.appId === packaged.appId, 'NATIVE_APP_ID_MISMATCH');
  requireCondition(Array.isArray(native.packageClassList) && native.packageClassList.length > 0,
    'NATIVE_PLUGIN_REGISTRY_MISSING');
  requireCondition(JSON.stringify(native.packageClassList) === JSON.stringify(packaged.packageClassList),
    'NATIVE_PLUGIN_REGISTRY_DRIFT');

  const url = source.server?.url;
  if (!url) return { status: 'NOT_APPLICABLE', reason: 'LIVE_RELOAD_DISABLED' };
  requireCondition(isRunnerEndpointUrl(url), 'NATIVE_LIVE_RELOAD_NOT_LOOPBACK');
  requireCondition(source.server?.cleartext === true, 'NATIVE_LIVE_RELOAD_INVALID');

  const pluginsBefore = packaged.packageClassList.slice();
  const updated = {
    ...packaged,
    ...(source.ios ? { ios: { ...packaged.ios, ...source.ios } } : {}),
    server: { ...packaged.server, url, cleartext: true, ...(source.server.allowNavigation ? { allowNavigation: source.server.allowNavigation } : {}) },
    plugins: {
      ...packaged.plugins,
      SplashScreen: {
        ...packaged.plugins?.SplashScreen,
        ...(source.plugins?.SplashScreen ?? {}),
      },
    },
  };

  const temporary = path.join(path.dirname(destinationFile), '.capacitor.config.runner-' + process.pid + '.tmp');
  try {
    await writeFile(temporary, JSON.stringify(updated, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    await rename(temporary, destinationFile);
  } catch (error) {
    await unlink(temporary).catch(() => {});
    throw error;
  }
  const checked = JSON.parse(await readFile(destinationFile, 'utf8'));
  requireCondition(checked.server?.url === url && checked.server?.cleartext === true,
    'NATIVE_LIVE_RELOAD_CONFIG_NOT_APPLIED');
  requireCondition(JSON.stringify(checked.packageClassList) === JSON.stringify(pluginsBefore),
    'NATIVE_PLUGIN_REGISTRY_CHANGED');
  return {
    status: 'PASS',
    configuredPort: Number(new URL(url).port),
    registeredPlugins: pluginsBefore.length,
    launchAutoHide: checked.plugins?.SplashScreen?.launchAutoHide ?? null,
  };
}
