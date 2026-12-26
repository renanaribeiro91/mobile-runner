import { mkdtemp, mkdir, rm, realpath } from 'node:fs/promises';
import path from 'node:path';
import { dataDir } from '../../../src/shared/files/paths/paths.mjs';
import { fileURLToPath } from 'node:url';
export const root = fileURLToPath(new URL('../../../', import.meta.url));
export async function fixture(t) {
  const base = path.join(dataDir, 'fixtures');
  await mkdir(base, { recursive: true, mode: 0o700 });
  const directory = await realpath(await mkdtemp(path.join(base, 'test-')));
  // Chrome/OS sometimes finishes flushing a profile after the browser process closes.
  // Retry transient ENOTEMPTY/EBUSY only on this freshly owned fixture directory.
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 15, retryDelay: 200 }));
  return directory;
}

/** A real process whose working folder is `folder`, alive until the test ends: what a session leaves running that the Runner has no record of. */
export async function holdFolder(t, folder) {
  const { spawn } = await import('node:child_process');
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { cwd: folder, stdio: 'ignore' });
  t.after(() => child.kill());
  await new Promise(resolve => setTimeout(resolve, 150));
  return child;
}
