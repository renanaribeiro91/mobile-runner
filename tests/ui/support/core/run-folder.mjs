// Everything the screen tests and the captures create goes in one folder that leaves with the run; the test workers load this file too and inherit it.
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** The computer's own temporary folder, for what is read after the run: photos and the results of a failure. */
export const lastingFolder = process.env.MR_UI_TEMP_BASE ?? os.tmpdir();
if (!process.env.MR_UI_TEMP_BASE) {
  const temporary = mkdtempSync(path.join(lastingFolder, 'mrt-'));
  Object.assign(process.env, { MR_UI_TEMP_BASE: lastingFolder, TMPDIR: temporary, TMP: temporary, TEMP: temporary });
  process.once('exit', () => rmSync(temporary, { recursive: true, force: true, maxRetries: 5 }));
}
