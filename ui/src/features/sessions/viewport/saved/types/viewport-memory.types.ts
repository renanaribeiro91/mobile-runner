export type Preset = { id: string; name: string; group: string; width: number; height: number; dpr: number; mobile: boolean; touch: boolean; userAgent: string };
export type CustomDevice = { id: string; name: string; width: number; height: number; dpr: number };
export type Zoom = 'fit' | '1' | '0.75' | '0.5';
export type ViewportChoice = { device: string; width: number; height: number; rotated: boolean; zoom: Zoom; custom: CustomDevice[] };
