// @ts-check
export const FAMILIES = ['Pixel', 'Tablets', 'Dobráveis', 'Genéricos', 'iPhone', 'iPad', 'iPod'];
/** An Android virtual device made here is `mobile-runner-<model>-api<level>[-play][-<n>]`; `mobile-runner-<level>` is the one the installer makes and is not matched. */
export const CREATED_AVD = /^mobile-runner-[a-z0-9_]+-api[0-9_]+(?:-play)?(?:-\d+)?$/;
export const SIMULATOR_PREFIX = 'Mobile Runner - ';
export const RELEASES = { 37: '17', 36: '16', 35: '15', 34: '14', 33: '13', 32: '12L', 31: '12', 30: '11', 29: '10', 28: '9', 27: '8.1', 26: '8.0', 25: '7.1', 24: '7.0', 23: '6.0', 22: '5.1', 21: '5.0' };
export const IMAGE_TAGS = { google_apis: 'Google APIs', google_apis_playstore: 'Google Play' };
