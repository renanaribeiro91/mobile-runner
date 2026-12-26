export type Choice = { platform?: string; stage?: string; objective?: string; links?: Record<string, string> };
export type Memory = { project?: string; projects?: Record<string, Choice> };
