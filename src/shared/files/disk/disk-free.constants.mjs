/** What npm, yarn, pnpm, xcodebuild, gradle and pod print when the volume fills up under them. */
export const DISK_FULL_OUTPUT = /ENOSPC|No space left on device|There is not enough space on the disk|NSPOSIXErrorDomain Code=28/i;
