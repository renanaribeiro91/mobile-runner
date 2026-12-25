export const KINDS = { android: ['.apk', '.aab'], ios: ['.app', '.ipa'] };
export const SKIP = new Set(['node_modules', '.git', 'Pods', 'intermediates', 'tmp', 'generated', 'SourcePackages']);
export const APP_ID = /^[A-Za-z][\w]*(?:\.[A-Za-z][\w]*)+$/;
