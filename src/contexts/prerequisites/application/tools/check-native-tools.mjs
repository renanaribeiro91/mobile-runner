// @ts-check
import { access } from 'node:fs/promises';
import path from 'node:path';
import { errorMessages } from '../../../../shared/domain/errors/error-messages.mjs';
import { resolveBinary } from '../../../../shared/process/execution/binary/resolve-binary.mjs';
import { avdImageSdk, compatibleAvd } from '../../../devices/infrastructure/android/emulator/avd.mjs';
import { xcodeServes } from '../../../build/domain/capacitor-needs.mjs';
import { checkAcceleration } from '../../../toolchain/infrastructure/android/acceleration.mjs';
import { findAndroidStudio } from '../../../toolchain/infrastructure/android/android-studio.mjs';
import { androidSdks, hostAvdArchitecture } from '../../../toolchain/infrastructure/android/android-sdk.mjs';
import { withLoginEnv } from '../../../toolchain/infrastructure/environment/login/login-env.mjs';
import { findSdkManager } from '../../../toolchain/infrastructure/android/sdkmanager.mjs';
import { toolSearchDirs } from '../../../toolchain/infrastructure/environment/tools/toolchains.mjs';
import { probeXcode } from '../../../toolchain/infrastructure/apple/xcode.mjs';
import { XCODE_PROBLEMS } from '../../../toolchain/infrastructure/apple/xcode.constants.mjs';
import { fix, fixes, macFix } from '../../domain/prerequisite-fixes.mjs';

/** Hardware acceleration, as the emulator itself answers (`-accel-check`, exit 0 = usable: KVM, WHPX, AEHD, HAXM); on Linux, without an emulator to ask, /dev/kvm. */
export async function detectAcceleration(sdks, { check = checkAcceleration, resolve = resolveBinary, kvm = () => access('/dev/kvm', 6), platform = process.platform } = {}) {
  const emulator = await resolve('emulator', { extraDirs: toolSearchDirs(sdks.map(sdk => path.join(sdk, 'emulator'))) }).catch(() => null);
  let answer = emulator ? await check({ emulator }) : 'UNKNOWN';
  if (answer === 'UNKNOWN' && platform === 'linux') answer = await Promise.resolve(kvm()).then(() => 'READY', () => 'MISSING');
  if (answer === 'READY') return { id: 'acceleration', status: 'ok', message: 'Aceleração do emulador disponível.', fix };
  const how = platform === 'linux' ? 'Habilite KVM e conceda acesso ao dispositivo /dev/kvm.' : 'Ative a Plataforma de Hipervisor do Windows (ou instale o Android Emulator Hypervisor Driver) e a virtualização na BIOS.';
  return { id: 'acceleration', status: 'missing', code: 'PREREQ_MISSING', message: answer === 'MISSING' ? 'Aceleração do emulador indisponível: o emulador fica lento ou não abre.' : 'A aceleração do emulador ainda não pôde ser verificada: o emulador não foi encontrado.', fix: { ...fix, linux: how, win32: how } };
}

/** Acceleration only matters to the emulator: until it is installed (ready), a lack of it is a warning, not a missing piece. */
export async function accelerationItem(acceleration, emulator) {
  const [item, emulatorItem] = await Promise.all([acceleration, emulator]);
  return item.status !== 'ok' && emulatorItem.status !== 'ok'
    ? { ...item, status: 'warn', message: `${item.message} Ele só faz diferença depois que o emulador estiver instalado.` } : item;
}

/** The emulator counts when it lists a virtual device this computer can run and whose system image is on disk: the same rule that offers devices to a session. */
export async function emulatorVerdict(listing, { architecture = hostAvdArchitecture, compatible = compatibleAvd, imageSdk = avdImageSdk, sdks = androidSdks() } = {}) {
  const names = listing.split('\n').map(line => line.trim()).filter(name => /^[A-Za-z0-9._-]+$/.test(name));
  if (!names.length) return 'O emulador está instalado, mas falta criar o aparelho virtual.';
  const arch = await architecture();
  for (const name of names) if (await compatible(name, arch) && await imageSdk(name, sdks)) return true;
  return 'O emulador está instalado, mas nenhum aparelho virtual serve a este computador ou falta a imagem do sistema dele.';
}

/** The Xcode the Mac really has (selected, terms accepted), with what is missing said exactly, and whether it is recent enough for the projects. @param {{ ios: { name: string, xcode?: { xcode: number } | null }[] } | Promise<{ ios: { name: string, xcode?: { xcode: number } | null }[] }>} [needs] */
export async function detectXcode(probe = probeXcode, needs = { ios: [] }) {
  const result = await probe();
  if (result.ok) {
    const old = (await needs).ios.filter(project => !xcodeServes(result.version, project.xcode ?? null));
    if (old.length) return { id: 'xcode', status: 'warn', code: 'XCODE_PROJECT_VERSION', message: `Este Mac tem o Xcode ${result.version}, mas ${old.map(project => `${project.name} pede o ${project.xcode?.xcode} ou mais novo`).join('; ')}. Atualize o Xcode pela App Store.`, fix: macFix('xcode') };
    return { id: 'xcode', status: 'ok', message: `Xcode ${result.version} disponível.`, fix: macFix('xcode') };
  }
  const { reason } = /** @type {{ reason: 'MISSING' | 'NOT_SELECTED' | 'LICENSE' }} */ (result);
  return { id: 'xcode', status: 'missing', code: XCODE_PROBLEMS[reason], message: errorMessages[XCODE_PROBLEMS[reason]], fix: macFix('xcode') };
}

/**
 * The Android SDK check from what each SDK the Runner uses (the person's own and the one it installs) has: adb and an sdkmanager of any kind. An SDK with adb
 * and no Command-line Tools (Android Studio does not always install them) is usable: it only gets a notice and an update, never a block.
 * @param {{ adb: boolean, manager: boolean, home: boolean }[]} sdks
 */
export function sdkItem(sdks) {
  if (sdks.some(sdk => sdk.adb && sdk.manager)) return { id: 'sdk', status: 'ok', message: 'Android SDK encontrado.', fix: macFix('sdk') };
  if (sdks.some(sdk => sdk.adb)) return { id: 'sdk', status: 'warn', code: 'SDK_TOOLS_OUTDATED', message: 'Android SDK encontrado. Falta atualizar as ferramentas de linha de comando.', fix: macFix('sdk-tools') };
  return { id: 'sdk', status: 'missing', code: 'PREREQ_MISSING', message: sdks.some(sdk => sdk.home) ? 'O Android SDK está incompleto.' : 'O Android SDK não foi encontrado.', fix: macFix('sdk') };
}

/** Android Studio is offered, never owed: the apps build and run without it. */
export async function androidStudioItem(find = findAndroidStudio, { platform = process.platform, arch = process.arch } = {}) {
  const own = { id: 'android-studio', fix: fixes['android-studio'] };
  if (await find()) return { ...own, status: 'ok', message: 'Android Studio encontrado.' };
  // Google publishes none for Linux on ARM: nothing to offer there.
  return platform === 'linux' && arch !== 'x64' ? null
    : { ...own, status: 'warn', optional: true, message: 'Os apps rodam sem ele. Instale se você também vai abrir ou editar o código Android.' };
}

export async function macSdk() {
  const has = file => access(file).then(() => true, () => false);
  return sdkItem(await Promise.all(androidSdks(await withLoginEnv()).map(async home => ({ home: await has(home), adb: await has(path.join(home, 'platform-tools/adb')), manager: Boolean(await findSdkManager(home)) }))));
}
