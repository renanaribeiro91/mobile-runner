// @ts-check
import path from 'node:path';
import { readRevisionFile } from '../../projects/application/contract/reading/revision-files.mjs';
import { readProjectFile } from '../../projects/infrastructure/contracts/project-file.mjs';
import { androidFacts, declaredTeams } from '../../projects/infrastructure/inspection/native/native.mjs';
import { withLoginEnv } from '../../toolchain/infrastructure/environment/login/login-env.mjs';
import { isNewer } from '../../../shared/domain/values/order/version-order.mjs';
import { plistsOf, scenesOwed, swiftFilesOf } from '../domain/versions/ios-scenes.mjs';
import { capacitorNeeds } from '../domain/versions/capacitor-needs.mjs';
import { readJavaRequirement } from '../infrastructure/native/projects/java-requirement.mjs';

/** @typedef {{ java?: { major: number, max: number }, minSdk?: number | null, xcode?: { xcode: number } | null, teams?: string[], pods?: boolean, scenes?: 'adoptable' | 'own-window' | null, minIos?: string | null }} NativeNeeds */
/** @typedef {(name: string) => Promise<string | null>} Read */

const xcodeProjectOf = (/** @type {any} */ manifest) => String(manifest.platforms?.ios?.workspace ?? 'ios/App/App.xcworkspace').replace(/\.xcworkspace$/, '.xcodeproj');

/** What the app owes to iOS scenes, reading of it only what decides: most apps are settled by the AppDelegate and the Info.plist. @param {string} folder @param {string} project @param {Read} read */
async function owedScenes(folder, project, read) {
  const texts = async (/** @type {string[]} */ names) => (await Promise.all(names.map(name => read(`${folder}/${name}`)))).filter(text => text !== null);
  const [delegate, plists] = await Promise.all([read(`${folder}/App/AppDelegate.swift`), texts(plistsOf(project))]);
  if (!scenesOwed({ delegate, plists, sources: [] })) return null;
  return scenesOwed({ delegate, plists, sources: await texts(swiftFilesOf(project).map(name => `App/${name}`)) });
}

/** The oldest iOS the project says it runs on; null when it does not say. @param {string} project */
const oldestIosOf = project => [...project.matchAll(/\bIPHONEOS_DEPLOYMENT_TARGET = ([\d.]+);/g)].map(match => match[1]).reduce((/** @type {string | null} */ oldest, version) => !oldest || isNewer(oldest, version) ? version : oldest, null);

/** The oldest Android the project says it runs on; null when it does not say, or when a variant says another. @param {string} gradle @param {string} variables */
const minSdkOf = (gradle, variables) => (gradle.match(/^\s*minSdk(?:Version)?\b/gm) ?? []).length === 1 ? androidFacts(gradle, variables).minSdk : null;

/**
 * What one project needs of the computer for one platform, from its own files: the only place that says it, for Ajustes (the project's folder) and for a session (the chosen commit).
 * @param {any} manifest @param {'android' | 'ios'} platform @param {Read} read @returns {Promise<NativeNeeds>}
 */
async function nativeNeeds(manifest, platform, read) {
  if (platform === 'android') {
    const [java, gradle, kotlin, variables] = await Promise.all([withLoginEnv().then(env => readJavaRequirement(read, env)), read('android/app/build.gradle'), read('android/app/build.gradle.kts'), read('android/variables.gradle')]);
    return { java, minSdk: minSdkOf(gradle ?? kotlin ?? '', variables ?? '') };
  }
  const xcodeProject = xcodeProjectOf(manifest), folder = path.posix.dirname(xcodeProject);
  const [pkg, project, podfile, swiftPackages] = await Promise.all([read('package.json'), read(`${xcodeProject}/project.pbxproj`), read(`${folder}/Podfile`), read(`${folder}/CapApp-SPM/Package.swift`)]);
  // CocoaPods is spared only when the project shows it uses Swift Package Manager: an ios/ its own scripts create says nothing yet.
  return { xcode: capacitorNeeds(pkg), teams: declaredTeams(project ?? ''), scenes: await owedScenes(folder, project ?? '', read), minIos: oldestIosOf(project ?? ''), pods: podfile !== null || swiftPackages === null };
}

/** @param {{ checkoutPath: string, manifest: any }} repository @returns {Read} */
const fromFolder = ({ checkoutPath, manifest }) => name => readProjectFile(checkoutPath, path.posix.join(manifest.packageRoot ?? '.', name)).catch(() => null);

/** @param {{ checkoutPath: string, manifest: any }} repository @param {'android' | 'ios'} platform */
export const folderNeeds = (repository, platform) => nativeNeeds(repository.manifest, platform, fromFolder(repository));

/** The same of a chosen commit; android/ and ios/ kept out of Git come from the project's folder, as the session itself takes them. @param {{ checkoutPath: string, manifest: any }} repository @param {'android' | 'ios'} platform @param {{ root: string, sha: string }} source */
export const commitNeeds = (repository, platform, { root, sha }) => {
  const folder = fromFolder(repository);
  return nativeNeeds(repository.manifest, platform, async name => await readRevisionFile(root, sha, path.posix.join(repository.manifest.packageRoot ?? '.', name), true).catch(() => null) ?? folder(name));
};
