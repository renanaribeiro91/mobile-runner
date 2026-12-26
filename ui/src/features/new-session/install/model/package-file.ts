import type { Platform } from '../types/install-file.types';

const extensions: Record<Platform, string[]> = { android: ['apk'], ios: ['ipa', 'app'] };
export const pickable = [...extensions.android, ...extensions.ios];
export const accepted: Record<Platform, string> = { android: 'um .apk', ios: 'um .ipa ou .app' };
export const platformOf = (path: string): Platform | null => /\.apk$/i.test(path) ? 'android' : /\.(ipa|app)\/?$/i.test(path) ? 'ios' : null;
