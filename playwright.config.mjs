import { defineConfig } from '@playwright/test';
import path from 'node:path';
import { lastingFolder } from './tests/ui/support/core/run-folder.mjs';
import './tests/ui/support/windows/hidden-electron.mjs';

// What a test waits for is a condition, not a clock: a busy machine only makes the wait longer. Results stay out of the Runner's own data folder.
export default defineConfig({ workers: 1, expect: { timeout: 20000 }, timeout: 120000, outputDir: path.join(lastingFolder, 'mobile-runner-playwright-results'),
  use: { video: 'off', reducedMotion: 'reduce' } });
