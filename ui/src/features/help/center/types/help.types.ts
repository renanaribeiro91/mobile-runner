/** A guide and the topic in it a link opens. */
export type Place = { file: string; anchor: string };
/** The guide another screen asked for; `request` grows at every ask. */
export type AskedGuide = { file: string; request: number };
