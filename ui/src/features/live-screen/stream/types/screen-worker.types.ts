/** What the window sends the worker that paints the device screen: the page's main thread only forwards bytes. `past`: a picture already replaced, sent so the newest can be decoded. */
export type MirrorIn = { type: 'canvas'; canvas: OffscreenCanvas } | { type: 'start' } | { type: 'stop' } | { type: 'h264'; key: boolean; past: boolean; data: Uint8Array } | { type: 'image'; data: Uint8Array } | { type: 'png'; id: number };
/** What it answers: the first picture of a start and every change of its size (the phone turned), a browser that cannot decode H.264, a screenshot. */
export type MirrorOut = { type: 'frame'; width: number; height: number } | { type: 'unsupported' } | { type: 'png'; id: number; bytes: Uint8Array | null };
