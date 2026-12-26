// @ts-check
export const KEYS = {
  enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
  delete: { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 },
  tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 },
  escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 },
};
export const NOT_IN_A_BROWSER = 'Início e apps recentes não existem no navegador; use voltar, avançar, recarregar, enter, apagar, tab ou esc.';
export const NOT_ACTIONABLE = { HIDDEN: 'o elemento está escondido', COVERED: 'outro elemento está por cima dele', DISABLED: 'o elemento está desativado' };
export const LONG_PRESS_MS = 600;
export const GESTURE_STEPS = 8;
export const GESTURE_PAUSE_MS = 16;
export const SETTLE_MS = 150;
