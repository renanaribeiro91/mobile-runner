// @ts-check
/** Only the shipped sources (electron-builder files, ui/ instead of its dist/): tool state such as .omc/ is rewritten by editors/agents and, without HOME, git does not apply the user's global excludes. */
export const RUNNER_SOURCE_PATHS = ['electron', 'src', 'ui', 'package.json', 'package-lock.json'];
