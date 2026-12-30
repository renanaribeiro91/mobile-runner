/** An app that opens and closes at once looks open for a moment: it only counts as open after this. */
export const SETTLE_MS = 3000;
export const ANDROID_START_TRIES = 15;
/** What the icon of the phone sends: opened any other way, the next touch on the icon puts a second screen over the first. */
export const FROM_ICON = ['-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER'];
