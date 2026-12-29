// @ts-check
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { asksForScenes, plistsOf, scenesOwed, storyboardOf } from '../../../domain/versions/ios-scenes.mjs';
import { SCENE_DELEGATE, sceneManifest } from './ios-scenes.constants.mjs';
import { writeInCopy } from './write-in-copy.mjs';

const read = (/** @type {string} */ file) => readFile(file, 'utf8').catch(() => null);
const present = (/** @type {(string | null)[]} */ texts) => texts.filter(text => text !== null);

/**
 * An app compiled by Xcode 27 is closed by iOS 27 at launch unless it adopts scenes, which Capacitor projects only do from 8.5 on. The session's copy adopts them
 * with the app's own storyboard; the person's project is never written. An app with scenes of its own, with a window it builds itself or that is not the Capacitor
 * template is left as it is. Safe to repeat: a second pass finds the scenes there.
 * @param {string} work the session's copy @param {string | null} xcode what `xcodebuild -version` says @returns {Promise<'adopted' | 'own-window' | null>} what was done, or that only the project can do it; null when nothing is owed
 */
export async function adoptScenes(work, xcode) {
  if (!asksForScenes(/^Xcode (\d+)/.exec(xcode ?? '')?.[1])) return null;
  const root = path.join(work, 'ios/App'), file = path.join(root, 'App/AppDelegate.swift');
  const swift = await read(file);
  if (swift === null) return null;
  const project = (await readdir(root).catch(() => /** @type {string[]} */ ([]))).find(name => name.endsWith('.xcodeproj'));
  const files = plistsOf(project ? await read(path.join(root, project, 'project.pbxproj')) ?? '' : '').map(name => path.join(root, name));
  const others = (await readdir(path.join(root, 'App'), { recursive: true }).catch(() => /** @type {string[]} */ ([]))).filter(name => name.endsWith('.swift') && name !== 'AppDelegate.swift');
  const [plists, sources] = await Promise.all([Promise.all(files.map(read)), Promise.all(others.map(name => read(path.join(root, 'App', name))))]);
  const owed = scenesOwed({ delegate: swift, plists: present(plists), sources: present(sources) });
  if (owed !== 'adoptable') return owed;
  /** @type {[string, string][]} */
  const changes = plists.flatMap((text, index) => {
    const storyboard = text && storyboardOf(text);
    if (!storyboard) return [];
    const end = text.search(/<\/dict>\s*<\/plist>\s*$/);
    return [/** @type {[string, string]} */ ([files[index], text.slice(0, end) + sceneManifest(storyboard) + text.slice(end)])];
  });
  return await writeInCopy(work, [[file, swift + SCENE_DELEGATE], ...changes]) ? 'adopted' : null;
}
