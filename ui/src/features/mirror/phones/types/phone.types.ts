/** `direct`: this computer opens the iPhone's own screen, with no cable and nothing to do on it. */
export type Phone = { id: string; platform: 'android' | 'ios'; name: string; connection?: 'usb' | 'wifi'; direct?: boolean; ready: boolean; missing?: string };
/** A phone already used here that this computer does not see now. */
export type SavedPhone = Pick<Phone, 'id' | 'platform' | 'name'>;
/** What a phone on screen gives the page to compose both in one picture. */
export type Tile = { canvas: HTMLCanvasElement; name: string; live: boolean; width: number; height: number };
