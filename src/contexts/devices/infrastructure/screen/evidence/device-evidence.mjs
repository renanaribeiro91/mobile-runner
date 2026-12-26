import { readFile, writeFile } from 'node:fs/promises';
import { rename } from '../../../../../shared/files/content/raw-fs.mjs';
import path from 'node:path';

const file = (/** @type {string} */ dataDir) => path.join(dataDir, 'device-evidence.json');

/** What the Runner saw happen on each physical iPhone (by udid), as `{ automation: 'ok' | 'missing', at }`. */
export async function readDeviceEvidence(/** @type {string} */ dataDir) {
  try {
    const parsed = JSON.parse(await readFile(file(dataDir), 'utf8'));
    return Object.fromEntries(Object.entries(parsed).filter(([, item]) => item && ['ok', 'missing'].includes(item.automation) && Number.isFinite(item.at)));
  } catch { return {}; }
}

let writes = Promise.resolve();
let writeCount = 0;
/**
 * Remembers the latest outcome for one iPhone; a later start revalidates it by writing again. Writes of two phones queue, so neither
 * overwrites the other's entry, and each uses its own temporary file. `onRecorded` runs once the file is in place.
 */
export function recordAutomation(/** @type {string} */ dataDir, /** @type {string} */ udid, /** @type {'ok' | 'missing'} */ automation, at = Date.now(), onRecorded = () => {}) {
  const work = writes.then(async () => {
    const known = await readDeviceEvidence(dataDir);
    const temporary = `${file(dataDir)}.${process.pid}.${++writeCount}.tmp`;
    await writeFile(temporary, JSON.stringify({ ...known, [udid]: { automation, at } }), { mode: 0o600 });
    await rename(temporary, file(dataDir));
    onRecorded();
  });
  writes = work.catch(() => {});
  return work;
}
