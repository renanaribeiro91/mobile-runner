export type PrerequisiteLink = { code: string; title: string; url: string | null; instructions: string[]; installId?: string | null };
export type Action = { code: string; title: string; installUrl?: string; configureUrl?: string; instructions: string[]; installId?: string | null };
export type RequirementsFocus = { kind: 'project'; repositoryId: string; stage?: string; platform?: string; variant?: string; tab?: 'config' | 'values'; key?: string };
