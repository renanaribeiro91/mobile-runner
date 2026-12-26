// Every Electron a test or a capture opens keeps its windows invisible and out of the person's way.
import { _electron as electron } from '@playwright/test';
import path from 'node:path';

const launch = electron.launch;
const guard = path.join(import.meta.dirname, 'background-windows.cjs');
electron.launch = options => launch.call(electron, { ...options, args: ['-r', guard, ...(options?.args ?? [])] });

export { electron };
