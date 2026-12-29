// @ts-check
import path from 'node:path';
import { dataDir } from '../../../../../shared/files/paths/paths.mjs';
import { JDK_MAJORS } from './toolchains.constants.mjs';

/** Toolchains the Runner installs for the user live here, inside dataDir; nothing touches the shell profile. */
export const toolchainRoot = path.join(dataDir, 'toolchains');
export const managedAndroidSdk = path.join(toolchainRoot, 'android-sdk');
export const managedXcbeautifyDir = path.join(toolchainRoot, 'xcbeautify');
export const managedCocoaPodsDir = path.join(toolchainRoot, 'cocoapods');
/** WebDriverAgent: the pinned source and, beside it, one build per Xcode (see `wda-manager.mjs`). */
export const managedWdaDir = path.join(toolchainRoot, 'wda');
export const managedJdkDir = (/** @type {number} */ major, base = toolchainRoot) => path.join(base, `jdk-${major}`);
/** macOS JDK archives keep the runtime under Contents/Home. */
export const managedJdkHome = (/** @type {number} */ major, platform = process.platform, base = toolchainRoot) => platform === 'darwin' ? path.join(managedJdkDir(major, base), 'Contents/Home') : managedJdkDir(major, base);
export const javaBinary = (/** @type {string} */ home, platform = process.platform) => path.join(home, 'bin', platform === 'win32' ? 'java.exe' : 'java');

/** The CocoaPods the Runner installs, only when the computer has none that works: searched before the computer's own, or a broken one would stay in use. */
export const managedCocoaPodsBin = path.join(managedCocoaPodsDir, 'bin');
/** Where the other programs installed by the Runner live; searched after the user's own PATH. */
export const managedBinDirs = [...JDK_MAJORS.map(major => path.join(managedJdkHome(major), 'bin'))];
