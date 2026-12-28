// @ts-check
export const FF = 0xff;
export const SOI_BYTE = 0xd8;
export const SOS_BYTE = 0xda;
export const EOI_BYTE = 0xd9;
/** The agent sends frames even of a still screen: this long without a byte, the phone is gone although the connection still looks open. */
export const SILENT_MS = 8000;
export const MAX_FRAME_BYTES = 32 * 1024 * 1024;
