// @ts-check
const WINDOWS_ENV_KEYS = ['USERPROFILE', 'TEMP', 'TMP', 'SystemRoot', 'COMSPEC', 'LOCALAPPDATA', 'APPDATA', 'PATHEXT'];
/** What a Windows child process needs beyond PATH to find its profile, temp folder and shell; empty elsewhere. */
export const windowsChildEnv = (platform = process.platform, source = process.env) => platform !== 'win32' ? {} :
  Object.fromEntries(WINDOWS_ENV_KEYS.filter(key => source[key] !== undefined).map(key => [key, source[key]]));
