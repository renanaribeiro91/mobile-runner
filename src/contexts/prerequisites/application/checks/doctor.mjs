// @ts-check
import os from 'node:os';
import path from 'node:path';
import { freeBytesOf } from '../../../../shared/files/disk/disk-free.mjs';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';
import { detectSystemProxy } from '../../../../shared/network/system-proxy.mjs';
import { getSettings } from '../../../settings/infrastructure/preferences/settings.mjs';
import { readUserNpmrc, registryAuthStatus, resolveRegistryUrl, vaultTokenApplies } from '../../../source/infrastructure/dependencies/registry/registry.mjs';
import { diskVerdict, isPublicRegistryHost, registryWhat, whatOf } from '../../../toolchain/domain/check-copy.mjs';
import { androidSdks } from '../../../toolchain/infrastructure/android/android-sdk.mjs';
import { hasIosRuntime } from '../../../toolchain/infrastructure/environment/tools/tool-probes.mjs';
import { refreshToolSearchDirs } from '../../../toolchain/infrastructure/environment/tools/tool-search.mjs';
import { fix, macFix, macFixes } from '../../domain/prerequisite-fixes.mjs';
import { linuxFirewall, macFirewall, windowsFirewall } from '../network/check-firewall.mjs';
import { appleAccountItem } from '../apple/check-apple-account.mjs';
import { detectJava } from '../tools/check-java.mjs';
import { accelerationItem, androidStudioItem, cocoapodsItem, detectAcceleration, emulatorVerdict, macSdk } from '../tools/check-native-tools.mjs';
import { detectXcode } from '../tools/check-xcode.mjs';
import { detectNode } from '../tools/check-node.mjs';
import { executable } from '../tools/check-program.mjs';
import { cocoapodsAnswer, gitAnswer, simulatorItem } from '../tools/check-xcode-tools.mjs';
import { OWN_ANSWER } from './doctor.constants.mjs';
import { corporateProxyItem } from '../network/corporate-proxy.mjs';
import { projectNetworkCheckBounded } from '../network/check-project-network.mjs';
import { projectNeeds } from './project-needs.mjs';
import { prerequisiteFor, prerequisiteLink } from '../catalog/prerequisite-catalog.mjs';

/** The disk item: the same verdict as the plan's (`diskVerdict`), as the doctor words it. @param {number} freeBytes */
export function diskItem(freeBytes) {
  const { status, message } = diskVerdict(freeBytes);
  return { id: 'disk', status: status === 'blocked' ? 'missing' : status, ...(status === 'ok' ? {} : { code: status === 'blocked' ? 'DISK_SPACE_CRITICAL' : 'DISK_LOW' }), message, what: whatOf('disk'), fix: { darwin: macFixes.disk, linux: macFixes.disk, win32: macFixes.disk } };
}

/** What the screen shows for one check: its install link (none for a Java that is only slow) and the action text of this system. */
export function presentItem(item) {
    // A Java that is only slow, or a simulator that comes after Xcode, has nothing to install yet.
    const link = OWN_ANSWER.includes(item.code) ? null : prerequisiteLink(prerequisiteFor(item.code === 'SDK_TOOLS_OUTDATED' ? 'sdk-tools' : item.id));
    // An Xcode that is already here only waits for its terms and its first preparation, which the Runner does with the person's yes.
    const terms = ['XCODE_LICENSE_REQUIRED', 'NATIVE_XCODE_FIRST_LAUNCH'].includes(item.code);
    if (link && terms) link.installId = 'xcode-terms';
    if (link && item.code === 'XCODE_NOT_SELECTED') link.installId = 'xcode-open';
    if (link && item.code === 'XCODE_PROJECT_VERSION') link.installId = 'xcode-update';
    const withLink = link ? { ...item, prerequisite: link } : item;
    if (process.platform !== 'darwin') return { ...withLink, action: item.fix?.[process.platform] ?? '' };
    const adjusted = { ...withLink, fix: (['registry', 'project-network', 'proxy', 'corporate-ca'].includes(item.id) || [...OWN_ANSWER, 'SDK_TOOLS_OUTDATED'].includes(item.code)) && item.fix ? item.fix : macFix(item.id) };
    return { ...adjusted, action: terms ? macFixes['xcode-terms'] : adjusted.fix.darwin };
}

/** @param {{ secretBridge?: { get(scope: string, key: string): Promise<string | undefined> } }} [options] The Runner's vault, where the token saved in Ajustes lives. */
export async function doctorHost({ secretBridge } = {}) {
  await refreshToolSearchDirs();
  const sdks = androidSdks();
  const needs = projectNeeds();
  const proxy = await detectSystemProxy().then(found => corporateProxyItem(found), () => null); // before the registry check reads the proxy variables
  const network = projectNetworkCheckBounded();
  const emulator = executable('emulator', 'Emulador Android', 'emulator', ['-list-avds'], { extraDirs: sdks.map(sdk => path.join(sdk, 'emulator')), accept: emulatorVerdict, fix: process.platform === 'darwin' ? macFix('emulator') : undefined });
  // Xcode first: when it is there but not selected, asking for it is what points the Runner's programs at it.
  const xcode = process.platform === 'darwin' ? detectXcode(undefined, needs) : null;
  const git = executable('git', 'Git', 'git', ['--version'], { fix: process.platform === 'darwin' ? macFix('git') : undefined });
  const checks = [
    xcode ? Promise.all([git, xcode]).then(([item, found]) => gitAnswer(item, found)) : git,
    detectJava(undefined, needs),
    detectNode(),
    executable('adb', 'Programa de conexão com o Android', 'adb', ['version'], { extraDirs: sdks.map(sdk => path.join(sdk, 'platform-tools')), fix: process.platform === 'darwin' ? macFix('adb') : undefined }),
    emulator,
    androidStudioItem(),
    (async () => {
      try { return diskItem(await freeBytesOf(dataDir).catch(error => error.code === 'ENOENT' ? freeBytesOf(os.homedir()) : Promise.reject(error))); }
      catch { return { id: 'disk', status: 'warn', code: 'PREREQ_MISSING', message: 'Não foi possível verificar o espaço em disco.', fix }; }
    })(),
    proxy,
    network,
    (async () => {
      // The same token sources as a session: the one saved in Ajustes (the Runner's vault) or the user's ~/.npmrc; only presence is checked, never the value.
      const npmrc = await readUserNpmrc(); let registry;
      try { registry = resolveRegistryUrl({ npmrc, configured: (await getSettings()).registryUrl }); }
      catch { return { id: 'registry', status: 'missing', code: 'CONFIG_INVALID', message: 'O endereço do registro npm é inválido.', what: registryWhat(), fix }; }
      const saved = vaultTokenApplies(registry) && Boolean(await secretBridge?.get('registry/default', 'TOKEN').catch(() => undefined));
      const auth = saved ? { status: 'ok' } : registryAuthStatus(registry, npmrc);
      const what = registryWhat(new URL(registry).host);
      if (auth.status === 'ok') return { id: 'registry', status: 'ok', message: 'Token encontrado.', what, fix };
      // Public downloads need no token: it is owed only when a project's own server refused for lack of one.
      const optional = isPublicRegistryHost(new URL(registry).host) && (await network)?.code !== 'REGISTRY_AUTH_MISSING';
      return { id: 'registry', status: 'warn', ...(optional ? { optional: true } : {}), message: 'Nenhum token salvo. Só é necessário se as dependências do projeto vêm de um endereço privado.', what, fix: { darwin: 'Se precisar, informe o token aqui.', win32: 'Se precisar, informe o token aqui.', linux: 'Se precisar, informe o token aqui.' } };
    })(),
  ];
  if (xcode) checks.push(
    macSdk(), macFirewall(),
    xcode, appleAccountItem(xcode, needs),
    Promise.all([executable('cocoapods', 'CocoaPods', 'pod', ['--version'], { fix: macFix('cocoapods'), timeout: 20000 }), needs, xcode]).then(([item, { ios }, found]) => cocoapodsItem(cocoapodsAnswer(item, found), ios)),
    // The first answer after a new Xcode takes long: it prepares the simulators.
    xcode.then(async found => simulatorItem(await executable('simctl', 'Simulador do iPhone', 'xcrun', ['simctl', 'list', 'runtimes'], { accept: hasIosRuntime, refused: 'NO_IOS_RUNTIME', fix: macFix('simctl'), timeout: 20000 }), found)),
  );
  if (process.platform === 'linux') {
    checks.push(linuxFirewall());
    checks.push(executable('unzip', 'unzip', 'unzip', ['-v']));
  }
  if (process.platform === 'win32') checks.push(windowsFirewall());
  if (process.platform === 'linux' || process.platform === 'win32') checks.push(accelerationItem(detectAcceleration(sdks), emulator));
  return (await Promise.all(checks)).filter(Boolean).map(presentItem);
}
