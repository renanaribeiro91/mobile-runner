// @ts-check
import path from 'node:path';
import { readRevisionFile } from '../../projects/application/contract/reading/revision-files.mjs';
import { readProjectFile } from '../../projects/infrastructure/contracts/project-file.mjs';
import { declaredTeams } from '../../projects/infrastructure/inspection/native/native.mjs';
import { withLoginEnv } from '../../toolchain/infrastructure/environment/login/login-env.mjs';
import { capacitorNeeds } from '../domain/capacitor-needs.mjs';
import { readJavaRequirement } from '../infrastructure/native/projects/java-requirement.mjs';

/** @typedef {{ java?: { major: number, max: number }, xcode?: { xcode: number } | null, teams?: string[], pods?: boolean }} NativeNeeds */
/** @typedef {(name: string) => Promise<string | null>} Read */

const xcodeProjectOf = (/** @type {any} */ manifest) => String(manifest.platforms?.ios?.workspace ?? 'ios/App/App.xcworkspace').replace(/\.xcworkspace$/, '.xcodeproj');

/**
 * What one project needs of the computer for one platform, from its own files: the only place that says it, for Ajustes (the project's folder) and for a session (the chosen commit).
 * @param {any} manifest @param {'android' | 'ios'} platform @param {Read} read @returns {Promise<NativeNeeds>}
 */
async function nativeNeeds(manifest, platform, read) {
  if (platform === 'android') return { java: await readJavaRequirement(read, await withLoginEnv()) };
  const xcodeProject = xcodeProjectOf(manifest), folder = path.posix.dirname(xcodeProject);
  const [pkg, project, podfile, swiftPackages] = await Promise.all([read('package.json'), read(`${xcodeProject}/project.pbxproj`), read(`${folder}/Podfile`), read(`${folder}/CapApp-SPM/Package.swift`)]);
  // CocoaPods is spared only when the project shows it uses Swift Package Manager: an ios/ its own scripts create says nothing yet.
  return { xcode: capacitorNeeds(pkg), teams: declaredTeams(project ?? ''), pods: podfile !== null || swiftPackages === null };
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
