/** `direct`: this computer opens the iPhone's own screen, with no cable and nothing to do on it. */
export type Phone = { id: string; platform: 'android' | 'ios'; name: string; connection?: 'usb' | 'wifi'; direct?: boolean; ready: boolean; missing?: string };
/** What a phone on screen gives the page to compose both in one picture. */
export type Tile = { canvas: HTMLCanvasElement; name: string; live: boolean; width: number; height: number };
