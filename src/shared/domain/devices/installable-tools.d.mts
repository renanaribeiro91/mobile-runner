export type InstallableTool = { order: number; label: string; hostOS: string[]; versioned?: boolean; licensed?: 'android' | 'xcode'; needsJava?: boolean; byPerson?: boolean };
export const INSTALLABLE_TOOLS: Readonly<Record<string, InstallableTool | undefined>>;
export const installableIds: readonly string[];
export const licensedIds: readonly string[];
