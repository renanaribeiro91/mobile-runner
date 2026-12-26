/** Stage helpers shared by the screens: every environment is listed and labelled the same way, in the project's order. */
export type StageSpec = { name?: string } | null | undefined;
export type StageMap = Record<string, unknown>;
export type Cells = Record<string, Record<string, Record<string, { available: boolean }>>>;
