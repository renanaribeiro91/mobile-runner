import { WIDTH_KEY, DEFAULT_WIDTH } from '../constants/log-flyout.constants.ts';

export const widthKept = () => { try { return Number(localStorage.getItem(WIDTH_KEY)) || DEFAULT_WIDTH; } catch { return DEFAULT_WIDTH; } };
