// @ts-check
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { OWN_SCENES, OWN_WINDOW, SCENE_DELEGATE, SCENES_XCODE, sceneManifest } from './ios-scenes.constants.mjs';
import { writeInCopy } from './write-in-copy.mjs';

const read = (/** @type {string} */ file) => readFile(file, 'utf8').catch(() => null);
const codeOf = (/** @type {string} */ swift) => swift.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');

/** The Info.plist files the project's targets name, inside its own folder. @param {string} root */
async function plistFiles(root) {
  const project = (await readdir(root).catch(() => /** @type {string[]} */ ([]))).find(name => name.endsWith('.xcodeproj'));
  const text = project ? await read(path.join(root, project, 'project.pbxproj')) ?? '' : '';
  const named = [...text.matchAll(/\bINFOPLIST_FILE = "?([^";]+)"?;/g)].map(match => match[1].replace(/^\$\((?:SRCROOT|PROJECT_DIR)\)\//, ''));
  return [...new Set(named)].filter(file => !/^\/|\.\.|\$/.test(file)).map(file => path.join(root, file));
}

/**
 * An app compiled by Xcode 27 is closed by iOS 27 at launch unless it adopts scenes, which Capacitor projects only do from 8.5 on. The session's copy adopts them
 * with the app's own storyboard; the person's project is never written. An app with scenes of its own, with a window it builds itself or that is not the Capacitor
 * template is left as it is. Safe to repeat: a second pass finds the scenes there.
 * @param {string} work the session's copy @param {string | null} xcode what `xcodebuild -version` says @returns {Promise<boolean>} whether the copy changed
 */
export async function adoptScenes(work, xcode) {
  if (!(Number(/^Xcode (\d+)/.exec(xcode ?? '')?.[1]) >= SCENES_XCODE)) return false;
  const root = path.join(work, 'ios/App'), file = path.join(root, 'App/AppDelegate.swift');
  const swift = await read(file);
  if (swift === null) return false;
  const code = codeOf(swift);
  if (!/@(?:UIApplicationMain|main)\s+(?:public |final )*class AppDelegate\b/.test(code) || !/\bvar window: UIWindow\?/.test(code) || OWN_WINDOW.test(code) || OWN_SCENES.test(code)) return false;
  const sources = (await readdir(path.join(root, 'App'), { recursive: true }).catch(() => /** @type {string[]} */ ([]))).filter(name => name.endsWith('.swift') && name !== 'AppDelegate.swift');
  for (const name of sources) if (OWN_SCENES.test(codeOf(await read(path.join(root, 'App', name)) ?? ''))) return false;
  /** @type {[string, string][]} */
  const changes = [];
  for (const plist of await plistFiles(root)) {
    const text = await read(plist), storyboard = /<key>UIMainStoryboardFile<\/key>\s*<string>([^<]+)<\/string>/.exec(text ?? '')?.[1];
    if (text === null || !storyboard) continue;
    if (text.includes('UIApplicationSceneManifest')) return false;
    const end = text.search(/<\/dict>\s*<\/plist>\s*$/);
    if (end >= 0) changes.push([plist, text.slice(0, end) + sceneManifest(storyboard) + text.slice(end)]);
  }
  return changes.length > 0 && writeInCopy(work, [[file, swift + SCENE_DELEGATE], ...changes]);
}

/** Whether the scenes in the copy are the Runner's. @param {string} work */
export const runnerScenes = async work => (await read(path.join(work, 'ios/App/App/AppDelegate.swift')))?.includes('class RunnerSceneDelegate') ?? false;
