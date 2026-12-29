// @ts-check
import { HOST_SYSTEMS } from './platforms.constants.mjs';

/**
 * Every tool the Runner installs, or opens the system's own installer for: the one list behind the catalog, the IPC schemas, the agent's tools and the buttons.
 * A new tool is one entry here and one installer in `tool-installs.mjs`; a test refuses one without the other.
 * `licensed`: whose terms someone has to accept. `needsJava`: its installer runs on Java. `byPerson`: what opens only the person can finish. `order`: what comes first on a new computer.
 * @typedef {{ order: number, label: string, hostOS: string[], versioned?: boolean, licensed?: 'android' | 'xcode', needsJava?: boolean, byPerson?: boolean }} InstallableTool
 */
const mac = ['darwin'];

/** @type {Readonly<Record<string, InstallableTool>>} */
export const INSTALLABLE_TOOLS = Object.freeze({
  // First: without it Apple's own Git does not run either, and its password is asked while the person is still here.
  'xcode-terms': { order: 0, label: 'Aceitar os termos do Xcode', hostOS: mac, licensed: 'xcode' },
  git: { order: 1, label: 'Instalar Git', hostOS: HOST_SYSTEMS },
  unzip: { order: 2, label: 'Instalar unzip', hostOS: ['linux'] },
  node: { order: 3, label: 'Instalar Node', hostOS: HOST_SYSTEMS, versioned: true },
  jdk: { order: 4, label: 'Instalar Java', hostOS: HOST_SYSTEMS, versioned: true },
  'android-sdk': { order: 5, label: 'Instalar Android SDK', hostOS: HOST_SYSTEMS, licensed: 'android', needsJava: true },
  'android-cmdline-tools': { order: 6, label: 'Atualizar', hostOS: HOST_SYSTEMS },
  'android-emulator': { order: 7, label: 'Instalar emulador Android', hostOS: HOST_SYSTEMS, licensed: 'android', needsJava: true },
  'android-sdk-update': { order: 8, label: 'Atualizar', hostOS: HOST_SYSTEMS, licensed: 'android', needsJava: true },
  'android-emulator-update': { order: 9, label: 'Atualizar', hostOS: HOST_SYSTEMS, licensed: 'android', needsJava: true },
  'android-studio-update': { order: 10, label: 'Atualizar', hostOS: HOST_SYSTEMS, licensed: 'android' },
  'xcode-update': { order: 11, label: 'Atualizar', hostOS: mac, byPerson: true },
  cocoapods: { order: 12, label: 'Instalar CocoaPods', hostOS: mac },
  'ios-simulator-runtime': { order: 13, label: 'Instalar simulador do iPhone', hostOS: mac },
  xcode: { order: 14, label: 'Instalar Xcode', hostOS: mac, byPerson: true },
  'xcode-open': { order: 15, label: 'Abrir Xcode', hostOS: mac, byPerson: true },
  // Last: optional and the largest download; the App Store brings Xcode meanwhile.
  'android-studio': { order: 16, label: 'Instalar Android Studio', hostOS: HOST_SYSTEMS, licensed: 'android' },
});

export const installableIds = Object.freeze(Object.keys(INSTALLABLE_TOOLS));
export const licensedIds = Object.freeze(installableIds.filter(id => INSTALLABLE_TOOLS[id].licensed));
