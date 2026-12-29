// @ts-check
/** The feed Android Studio itself reads to know there is a new one. */
export const STUDIO_FEED = 'https://dl.google.com/android/studio/patches/updates.xml';
export const XCODE_LISTING = 'https://itunes.apple.com/lookup?id=497799835';
/** The versions are looked up in the background: a slow network only means no news. */
export const LOOKUP_MS = 10_000;
/** New versions come out weeks apart: one answer serves for this long. */
export const FRESH_MS = 6 * 60 * 60 * 1000;
