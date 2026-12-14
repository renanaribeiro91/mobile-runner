// @ts-check
import { resolveBinary } from '../process/resolve-binary.mjs';
import { access, readdir } from 'node:fs/promises';
import path from 'node:path';
import { homedir } from 'node:os';

export async function browserExecutable() {
  const candidates = process.platform === 'darwin' ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium'] : process.platform === 'win32' ? [] : [];
  // Reuse an already installed headless runtime; never download a browser or touch its profiles.
  const cache = process.platform === 'darwin' ? path.join(homedir(), 'Library/Caches/ms-playwright') : path.join(homedir(), '.cache/ms-playwright');
  try {
    const versions = (await readdir(cache)).filter(name => /^chromium_headless_shell-\d+$/.test(name)).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const version of versions.reverse()) {
      const directory = process.platform === 'darwin' ? `chrome-headless-shell-mac-${process.arch === 'arm64' ? 'arm64' : 'x64'}` : 'chrome-headless-shell-linux64';
      candidates.unshift(path.join(cache, version, directory, 'chrome-headless-shell'));
    }
  } catch {}
  let executable;
  for (const candidate of candidates) { try { await access(candidate); executable = candidate; break; } catch {} }
  if (!executable) for (const name of ['chromium', 'chromium-browser', 'google-chrome']) {
    try { executable = await resolveBinary(name); break; } catch (error) { if (error.code !== 'BINARY_NOT_FOUND') throw error; }
  }
  return executable;
}
