import path from 'node:path';
import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { isSecretPath } from '../git/git-sources.mjs';

const NEVER_COPIED = new Set(['.env', '.env.local', '.npmrc', '.git', '.runner']);
/** Read once, when the app's server starts: an edit to them only counts after a new start. */
const READ_AT_START = ['angular.json', 'package-lock.json', 'package.json', 'capacitor.config.ts', 'capacitor.config.json'];
/** Where the project's scripts write what they generate, in the root and inside the native projects. */
const GENERATED_PATHS = ['capacitor.config.json', 'capacitor.config.ts', 'capacitor.plugins.json', 'ios/App/App/capacitor.config.json', 'ios/App/App/capacitor.plugins.json', 'ios/App/App/config.xml',
  'android/app/src/main/assets/capacitor.config.json', 'android/app/src/main/assets/capacitor.plugins.json'];

/** The files whose content when the session began is its baseline. */
export const BASELINE_PATHS = [...new Set([...READ_AT_START, ...GENERATED_PATHS])];
/** What the project's own scripts generate (Capacitor's config and plugin list): the build's copy wins over the folder's, so a change to it asks for a restart instead of overwriting it. */
export const generatedByBuild = relative => /(^|\/)(capacitor\.config\.(json|ts)|capacitor\.plugins\.json)$/.test(relative) || /^ios\/App\/App\/config\.xml$/.test(relative);
export const appliedByRestart = relative => READ_AT_START.includes(relative) || generatedByBuild(relative);

/** A path of the project, always with `/`, never leaving its folder. */
export function projectPath(relative) {
  requireCondition(typeof relative === 'string' && !path.isAbsolute(relative) && relative.length > 0, 'LIVE_PATH_INVALID');
  const value = relative.split(path.sep).join('/');
  requireCondition(!value.startsWith('../') && !value.includes('/../') && !value.startsWith('//') && value !== '..', 'LIVE_PATH_INVALID');
  return value;
}

export const excludedFrom = excludes => relative => relative.split('/').some(part => NEVER_COPIED.has(part)) || isSecretPath(relative)
  || excludes.some(prefix => relative === prefix || relative.startsWith(`${prefix.replace(/\/$/, '')}/`));
