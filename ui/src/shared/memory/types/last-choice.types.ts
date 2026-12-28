export type Choice = { platform?: string; stage?: string; objective?: string; devices?: Record<string, string>; links?: Record<string, string> };
export type Memory = { project?: string; projects?: Record<string, Choice> };
