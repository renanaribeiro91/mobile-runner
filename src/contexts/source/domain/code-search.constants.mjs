// @ts-check
export const MAX_TERMS = 10;
export const MAX_TERM_CHARS = 200;
/** Places shown for each term: enough to choose, few enough to read. */
export const MAX_PLACES = 3;
export const SNIPPET_CHARS = 160;
/** What a person never edits to change the app: generated, installed, bundled or copied files. */
export const LEFT_OUT = ['node_modules', 'dist', 'build', 'www', '.angular', '.git', 'coverage', 'Pods', 'DerivedData', '.gradle', 'assets/public', 'App/public', 'graphify-out'];
export const LEFT_OUT_FILES = ['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', '*.map', '*.min.js', '*.min.css', '*.svg', '*.snap'];
/** Code that only exercises the app: it repeats the texts and would hide where they come from. */
export const TEST_FILES = ['*.spec.*', '*.test.*', '*.stories.*', '*.mock.*', '__tests__', '__mocks__', 'mocks', 'e2e', 'cypress'];
