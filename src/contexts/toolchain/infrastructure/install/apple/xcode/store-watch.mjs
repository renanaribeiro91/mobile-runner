// @ts-check
import { readFile } from 'node:fs/promises';
import { vendoredFile } from '../../../../../../shared/files/content/vendored-file.mjs';
import { spawn } from '../../../../../../shared/process/execution/child/child.mjs';
import { XCODE_PLACES } from './install-xcode.constants.mjs';

const VENDOR = new URL('../../../../../../../vendor/appstore/', import.meta.url);

/** The program that reads the progress macOS publishes for a download of the App Store. */
export async function storeProgram(directory = VENDOR) {
  const { file, sha256 } = JSON.parse(await readFile(new URL('store-progress.json', directory), 'utf8'));
  return vendoredFile(file, directory, sha256);
}

/**
 * How far the App Store is with Xcode, whoever started it. `tell` gets the percentage as it changes and null when the App Store leaves it: finished, cancelled or paused, which only looking at the Mac again says.
 * It asks nothing of the App Store and stops with the Runner; without an answer there is simply no progress to show.
 * @param {{ tell: (percent: number | null) => void, program?: () => Promise<string>, start?: typeof spawn, platform?: NodeJS.Platform }} deps
 */
export function createStoreWatch({ tell, program = storeProgram, start = spawn, platform = process.platform }) {
  let watching = false;
  /** @type {number | null} */
  let percent = null;
  const heard = (/** @type {string} */ line) => {
    const now = /^\d+$/.test(line) ? Number(line) : null;
    if (now === percent) return;
    percent = now;
    tell(percent);
  };
  const ended = () => { watching = false; heard('-'); };
  return {
    /** Starts following; one that already follows only says again where it is, for a window that has just opened. */
    follow() {
      if (platform !== 'darwin') return;
      if (percent !== null) tell(percent);
      if (watching) return;
      watching = true;
      void program().then(file => {
        const child = start(file, XCODE_PLACES, { shell: false, stdio: ['pipe', 'pipe', 'ignore'] });
        let rest = '';
        child.stdout?.on('data', data => { const lines = `${rest}${data}`.split('\n'); rest = lines.pop() ?? ''; for (const line of lines) heard(line); });
        child.stdin?.on('error', () => {});
        child.once('error', ended);
        child.once('close', ended);
      }).catch(ended);
    },
  };
}
