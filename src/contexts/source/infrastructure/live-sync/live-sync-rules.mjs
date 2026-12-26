import path from 'node:path';
import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { isSecretPath } from '../git/sources/git-sources.mjs';
import { NEVER_COPIED, READ_AT_START } from './live-sync-rules.constants.mjs';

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
