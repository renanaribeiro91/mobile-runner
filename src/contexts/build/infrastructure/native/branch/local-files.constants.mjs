// @ts-check
export const MAX_BYTES = 1024 * 1024;
/** A native project has libraries of tens of MB that the app does not compile without. */
export const NATIVE_MAX_BYTES = 256 * MAX_BYTES;
/** The machine-local files a native build reads and a project keeps out of Git on purpose. */
export const LOCAL_NAMES = /^(?:local\.properties|keystore\.properties|key\.properties|google-services\.json|GoogleService-Info\.plist|[^/]+\.(?:jks|keystore))$/;
/** Where they live: the Android project, its app module and the module's flavor folders, and the iOS app folder. */
export const FOLDERS = ['android', 'android/app', 'ios/App', 'ios/App/App'];
/** The properties files that name another file (the signing key) by a path the build resolves from its own folder. */
export const KEY_PROPERTIES = /^(?:keystore|key)\.properties$/;
/** Gradle resolves `storeFile` from the app module (`file(...)`) or from the Android project (`rootProject.file(...)`): both are tried. */
export const STORE_BASES = ['android/app', 'android'];
/** What a native project folder holds that is rebuilt or fetched again, never carried: dependencies, build output and caches. */
export const REGENERATED = new Set(['Pods', 'build', 'DerivedData', '.runner-derived', '.gradle', '.idea', 'xcuserdata', 'node_modules']);
/** Apps already built, and what the system leaves in a folder: neither is part of the project. */
export const BUILT = /(?:\.(?:ipa|apk|aab|xcarchive|dSYM)|[\\/]\.DS_Store)$/;
