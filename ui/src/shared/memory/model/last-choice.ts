import { key } from '../constants/last-choice.constants.ts';
import type { Choice, Memory } from '../types/last-choice.types';

/** What the person last chose in Nova sessão: the project, and the objective, platform, environment, the device of each platform and the version of each linked project, per project. */
export function recall(): Memory {
  try { const stored: unknown = JSON.parse(localStorage.getItem(key) ?? '{}'); return stored && typeof stored === 'object' ? stored as Memory : {}; }
  catch { return {}; }
}

export function remember(project: string, choice: Choice = {}) {
  try {
    const memory = recall();
    localStorage.setItem(key, JSON.stringify({ project, projects: { ...memory.projects, [project]: { ...memory.projects?.[project], ...choice } } }));
  } catch { /* the choice just is not remembered */ }
}

export const lastChoice = (project: string): Choice => recall().projects?.[project] ?? {};
export type { Memory };
