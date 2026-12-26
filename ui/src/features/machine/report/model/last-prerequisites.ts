import type { Prerequisite } from '../types/machine.types';
import { PREREQUISITES_KEY } from '../constants/use-machine-check.constants.ts';

/** The last reading of the machine: the first screen shows it at once and the fresh check, run once the screen is idle, replaces it. */
export const lastPrerequisites = (): Prerequisite[] => {
  try { const value = JSON.parse(localStorage.getItem(PREREQUISITES_KEY) ?? '[]'); return Array.isArray(value) ? value.filter(item => item && typeof item.id === 'string' && typeof item.status === 'string' && typeof item.message === 'string') : []; } catch { return []; }
};
