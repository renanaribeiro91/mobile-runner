import { statfs } from 'node:fs/promises';

/** What npm, yarn, pnpm, xcodebuild, gradle and pod print when the volume fills up under them. */
export const DISK_FULL_OUTPUT = /ENOSPC|No space left on device|There is not enough space on the disk|NSPOSIXErrorDomain Code=28/i;

/** Free bytes under `directory`. MR_TEST_FREE_BYTES fixes the figure so a test never depends on how full the machine's disk is; tests of the disk rules inject their own probe. */
export async function freeBytesOf(directory) {
  const fixed = Number(process.env.MR_TEST_FREE_BYTES);
  if (Number.isFinite(fixed) && fixed > 0) return fixed;
  const info = await statfs(directory);
  return Number(info.bavail) * Number(info.bsize);
}
