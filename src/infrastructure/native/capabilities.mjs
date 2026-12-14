// @ts-check
import { access } from 'node:fs/promises';
import path from 'node:path';
import { homedir } from 'node:os';

async function exists(file) { try { await access(file); return true; } catch { return false; } }
export async function nativeCapabilities({ platform = process.platform, androidSdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT, xcode = '/Applications/Xcode.app/Contents/Developer' } = {}) {
  androidSdk ??= platform === 'darwin' ? path.join(homedir(), 'Library/Android/sdk') : platform === 'win32' ? path.join(process.env.LOCALAPPDATA ?? homedir(), 'Android/Sdk') : path.join(homedir(), 'Android/Sdk');
  const adb = androidSdk ? path.join(androidSdk, 'platform-tools', platform === 'win32' ? 'adb.exe' : 'adb') : null;
  return {
    android: { toolchain: adb && await exists(adb) ? 'DETECTED_NOT_VERIFIED' : 'TOOLCHAIN_MISSING', device: 'NOT_ATTACHED', build: 'NOT_RUN' },
    ios: { toolchain: platform === 'darwin' && await exists(path.join(xcode, 'usr/bin/xcodebuild')) ? 'DETECTED_NOT_VERIFIED' : 'TOOLCHAIN_MISSING', device: 'NOT_ATTACHED', build: 'NOT_RUN' },
  };
}
