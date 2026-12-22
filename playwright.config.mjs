import { _electron, defineConfig } from '@playwright/test';
import os from 'node:os';
import path from 'node:path';

// Every Electron a test opens keeps its windows invisible and out of the person's way.
const launch = _electron.launch;
_electron.launch = options => launch.call(_electron, { ...options, args: ['-r', path.resolve('tests/ui/background-windows.cjs'), ...(options?.args ?? [])] });

// What a test waits for is a condition, not a clock: a busy machine only makes the wait longer. Results stay out of the Runner's own data folder.
export default defineConfig({ workers: 1, expect: { timeout: 20000 }, timeout: 120000, outputDir: path.join(os.tmpdir(), 'mobile-runner-playwright-results'),
  use: { video: 'off', reducedMotion: 'reduce' } });
