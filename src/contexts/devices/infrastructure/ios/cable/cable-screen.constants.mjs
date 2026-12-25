// @ts-check
/** Enough for a smooth picture without spending on the frames a window would not draw. */
export const FRAMES_PER_SECOND = 30;
/** The phone sends frames even of a still screen; the first one also waits for the person to answer the macOS permission. */
export const SILENT_MS = 8000;
export const FIRST_MS = 60000;
/** @type {Record<string, string>} */
export const CAUSES = { permission: 'IPHONE_CABLE_PERMISSION', 'same-name': 'IPHONE_CABLE_SAME_NAME' };
