// @ts-check
/** adb's own words for a device that left or is only now coming back. */
export const ADB_LOST = /device '[^'\n]*' not found|device (?:offline|still (?:connecting|authorizing))|no devices\/emulators found|error: closed|protocol fault|connection reset/i;
