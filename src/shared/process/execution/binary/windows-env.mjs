// @ts-check
import { WINDOWS_ENV_KEYS } from './windows-env.constants.mjs';

/** What a Windows child process needs beyond PATH to find its profile, temp folder and shell; empty elsewhere. */
export const windowsChildEnv = (platform = process.platform, source = process.env) => platform !== 'win32' ? {} :
  Object.fromEntries(WINDOWS_ENV_KEYS.filter(key => source[key] !== undefined).map(key => [key, source[key]]));
