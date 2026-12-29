// @ts-check
import { OWN_SCENES, OWN_WINDOW, SCENES_XCODE } from './ios-scenes.constants.mjs';

const codeOf = (/** @type {string} */ swift) => swift.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
const inside = (/** @type {string} */ file) => !/^\/|\.\.|\$/.test(file);

/** Whether this Xcode builds apps that iOS closes when they have no scenes. @param {string | null | undefined} version as in `27.3` */
export const asksForScenes = version => Number.parseInt(version ?? '', 10) >= SCENES_XCODE;

/** The Info.plist files the targets of an Xcode project name, inside its own folder. @param {string} project text of project.pbxproj */
export const plistsOf = project => [...new Set([...project.matchAll(/\bINFOPLIST_FILE = "?([^";]+)"?;/g)].map(match => match[1].replace(/^\$\((?:SRCROOT|PROJECT_DIR)\)\//, '')))].filter(inside);

/** The other Swift files an Xcode project lists. @param {string} project text of project.pbxproj */
export const swiftFilesOf = project => [...new Set([...project.matchAll(/\bpath = "?([^";/]+\.swift)"?;/g)].map(match => match[1]))].filter(file => file !== 'AppDelegate.swift');

/** The storyboard an Info.plist opens the app with, when scenes can be added to it; null otherwise. @param {string} plist */
export const storyboardOf = plist => /<\/dict>\s*<\/plist>\s*$/.test(plist) ? /<key>UIMainStoryboardFile<\/key>\s*<string>([^<]+)<\/string>/.exec(plist)?.[1] ?? null : null;

/**
 * What an app owes to iOS scenes, from its own files. `adoptable` is the Capacitor template, which adopts them with its own storyboard; `own-window` builds its window itself, so only its
 * own code can. An app that already has scenes, or that is neither, owes nothing that is known: null.
 * @param {{ delegate: string | null, plists: string[], sources: string[] }} app @returns {'adoptable' | 'own-window' | null}
 */
export function scenesOwed({ delegate, plists, sources }) {
  const code = codeOf(delegate ?? '');
  if (!/@(?:UIApplicationMain|main)\s+(?:public |final )*class AppDelegate\b/.test(code) || !/\bvar window: UIWindow\?/.test(code)) return null;
  if ([code, ...sources.map(codeOf)].some(text => OWN_SCENES.test(text))) return null;
  const opening = plists.filter(plist => /<key>UIMainStoryboardFile<\/key>/.test(plist));
  if (opening.some(plist => plist.includes('UIApplicationSceneManifest')) || !opening.some(storyboardOf)) return null;
  return OWN_WINDOW.test(code) ? 'own-window' : 'adoptable';
}
