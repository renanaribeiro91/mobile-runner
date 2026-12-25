type Choice = { platform?: string; stage?: string; objective?: string; links?: Record<string, string> };
type Memory = { project?: string; projects?: Record<string, Choice> };

const key = 'runner.newSession';

/** What the person last chose in Nova sessão: the project, and the objective, platform, environment and the version of each linked project, per project. */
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
