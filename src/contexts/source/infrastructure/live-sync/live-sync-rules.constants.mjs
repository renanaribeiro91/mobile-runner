export const NEVER_COPIED = new Set(['.env', '.env.local', '.npmrc', '.git', '.runner']);
/** Read once, when the app's server starts: an edit to them only counts after a new start. */
export const READ_AT_START = ['angular.json', 'package-lock.json', 'package.json', 'capacitor.config.ts', 'capacitor.config.json'];
/** Where the project's scripts write what they generate, in the root and inside the native projects. */
export const GENERATED_PATHS = ['capacitor.config.json', 'capacitor.config.ts', 'capacitor.plugins.json', 'ios/App/App/capacitor.config.json', 'ios/App/App/capacitor.plugins.json', 'ios/App/App/config.xml',
  'android/app/src/main/assets/capacitor.config.json', 'android/app/src/main/assets/capacitor.plugins.json'];
/** The files whose content when the session began is its baseline. */
export const BASELINE_PATHS = [...new Set([...READ_AT_START, ...GENERATED_PATHS])];
