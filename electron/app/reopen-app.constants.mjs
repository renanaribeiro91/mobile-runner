// @ts-check
/** The name macOS gives to what it opened from this app's icon; a program inherits it from the one that started it. */
export const OPENED_BY_MACOS = /^application\.app\.mobilerunner\.\d[\w.-]*$/;
/** Only one try: a Runner macOS does not own even so opens as it is. */
export const REOPENED_ARG = '--reopened-by-macos';
