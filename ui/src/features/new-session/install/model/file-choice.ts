import type { FileChoice, Platform } from '../types/install-file.types';

export const noFile = (platform: Platform): FileChoice => ({ platform, file: '', devices: null, listFailed: false, device: '', asked: 0, checking: false, appName: '', problem: '' });
