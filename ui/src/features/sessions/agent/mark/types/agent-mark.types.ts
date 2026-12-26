export type Rect = { x: number; y: number; w: number; h: number };
export type Point = { x: number; y: number };
export type Mark = { id: number; rect?: Rect; at?: Point; screen: { w: number; h: number } };
