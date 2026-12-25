export type Input = { action: 'tap'; x: number; y: number } | { action: 'swipe'; x: number; y: number; x2: number; y2: number; durationMs: number; path?: Timed[] }
  | { action: 'text'; text: string } | { action: 'key'; key: 'back' | 'home' | 'apps' | 'enter' | 'delete' } | { action: 'power-off' };
export type Point = { x: number; y: number };
export type Timed = Point & { t: number };
export type Size = { width: number; height: number };
