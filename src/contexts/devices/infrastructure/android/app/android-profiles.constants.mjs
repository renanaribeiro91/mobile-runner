// @ts-check
// UserInfo flags (android.content.pm.UserInfo): the hex value `pm list users` prints.
export const FLAG_PRIMARY = 0x1;
export const FLAG_MANAGED_PROFILE = 0x20;
export const FLAG_DISABLED = 0x40;
export const FLAG_QUIET_MODE = 0x80;
export const ANDROID_USER_CHOICE = /^(work|personal|\d{1,5})$/;
