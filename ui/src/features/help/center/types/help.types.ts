export type Page = 'doctor' | 'repos' | 'new' | 'sessions' | 'mirror' | 'agents';
export type Guide = { file: string; title: string; page: Page; macOnly?: true };
export type Group = { title: string; guides: Guide[] };
/** A guide and the topic in it a link opens. */
export type Place = { file: string; anchor: string };
