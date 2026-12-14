import { statfs } from 'node:fs/promises';

/** Free bytes under `directory`. MR_TEST_FREE_BYTES fixes the figure so a test never depends on how full the machine's disk is; tests of the disk rules inject their own probe. */
export async function freeBytesOf(directory) {
  const fixed = Number(process.env.MR_TEST_FREE_BYTES);
  if (Number.isFinite(fixed) && fixed > 0) return fixed;
  const info = await statfs(directory);
  return Number(info.bavail) * Number(info.bsize);
}
