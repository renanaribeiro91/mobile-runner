// @ts-check
import { JDK_MAJORS } from '../../../toolchain/infrastructure/environment/tools/toolchains.constants.mjs';

// Folders the Runner creates and can rebuild or download again; each group is cleared as a whole, and only with no session running.
export const FOLDER_GROUPS = {
  installerCaches: ['npm-cache', 'yarn-cache', 'yarn-berry', 'pnpm-store', 'pnpm-cache'],
  gitCache: ['git-cache'],
  nodeRuntimes: ['runtimes'],
  androidSdk: ['toolchains/android-sdk'],
  jdks: JDK_MAJORS.map(major => `toolchains/jdk-${major}`),
  iosTools: ['toolchains/cocoapods', 'toolchains/wda'],
  evidence: ['evidence', 'recordings'],
};
export const DAY_MS = 24 * 60 * 60 * 1000;
