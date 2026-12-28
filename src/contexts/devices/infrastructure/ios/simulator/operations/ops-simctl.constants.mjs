// @ts-check
export const SERVICES = ['all', 'calendar', 'contacts-limited', 'contacts', 'location', 'location-always', 'photos-add', 'photos', 'media-library', 'microphone', 'motion', 'reminders', 'siri'];
export const NOTHING_TO_TERMINATE = /found nothing to terminate/;
export const NETWORK = 'O Simulador usa a rede do Mac: o Runner não consegue cortá-la nem limitá-la só para o aparelho.';
/** Where the Files app of the Simulator keeps "On My iPhone". */
export const FILES_APP = 'com.apple.DocumentsApp';
export const LOCAL_STORAGE = /^group\.com\.apple\.FileProvider\.LocalStorage\s+(\/.+)$/m;
/** The Darwin notifications the Simulator's own menu (Features, Face ID) posts: the device has a face or a finger on record, and the one shown now is it or is not. */
export const BIOMETRIC_ENROLLED = 'com.apple.BiometricKit.enrollmentChanged';
export const BIOMETRIC_SENSORS = ['fingerTouch', 'pearl'].map(sensor => `com.apple.BiometricKit_Sim.${sensor}`);
/** How much larger than the usual ("large") each text size of iOS is. */
export const TEXT_SCALES = { 'extra-small': 0.82, small: 0.88, medium: 0.94, large: 1, 'extra-large': 1.12, 'extra-extra-large': 1.24, 'extra-extra-extra-large': 1.35, 'accessibility-medium': 1.65, 'accessibility-large': 1.94,
  'accessibility-extra-large': 2.35, 'accessibility-extra-extra-large': 2.76, 'accessibility-extra-extra-extra-large': 3.12 };
export const STATUS_BAR_FLAGS = ['time', 'dataNetwork', 'wifiBars', 'cellularBars', 'operatorName', 'batteryState', 'batteryLevel'];
