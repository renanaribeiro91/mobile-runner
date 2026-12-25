// @ts-check
export const NO_APPS = 'Uma sessão web não tem apps: o navegador é o app. Use device_act com navigate.';
export const NATIVE_ONLY = 'Só existe em aparelho Android.';
export const PERMISSIONS = { geolocation: 'geolocation', notifications: 'notifications', camera: 'videoCapture', microphone: 'audioCapture', clipboard: 'clipboardReadWrite' };
export const NO_LIMITS = { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 };
/** The emulator's named speeds, as the browser's network conditions (kbps down, kbps up, latency in ms): one behaviour on every platform. */
export const PROFILES = { gsm: [14, 14, 500], gprs: [40, 20, 500], edge: [236, 118, 300], umts: [1920, 384, 150], hsdpa: [14400, 5760, 100], lte: [100000, 50000, 50], full: [-1, -1, 0] };
