export type Phone = { id: string; platform: 'android' | 'ios'; name: string; connection?: 'usb' | 'wifi'; ready: boolean; missing?: string; via?: 'mirroring' };
/** What a phone on screen gives the page to compose both in one picture. */
export type Tile = { canvas: HTMLCanvasElement; name: string; live: boolean; width: number; height: number };
