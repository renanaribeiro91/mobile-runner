// @ts-check
export const HEADER = 128;
export const MAX_PICTURE = 32 << 20;
export const KIND = { picture: 0, parameters: 1 };
export const START_CODE = Buffer.from([0, 0, 0, 1]);
export const COMPLETE_PICTURE = 5;
