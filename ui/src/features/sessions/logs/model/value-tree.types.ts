export type Node = string | number | boolean | null | { $: string } | { $o: string; p: [string, Node][] } | { $a: string; n: number; p: Node[] };
export type Frame = { function: string; url: string; line: number; column: number };
export type LogDetail = { args?: Node[]; stack?: Frame[]; url?: string; line?: number; host?: string; size?: number; verb?: string; ok?: boolean; ms?: number; viaServiceWorker?: boolean; serviceWorker?: boolean; times?: string[]; group?: { path: string[]; collapsed?: boolean; start?: boolean } };
export type Structure = Extract<Node, { p: unknown }>;
