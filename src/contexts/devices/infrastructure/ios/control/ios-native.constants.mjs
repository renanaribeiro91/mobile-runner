// @ts-check
export const KEYBOARD_MS = 400;
export const LONG_PRESS_S = 1;
export const DRAG_HOLD_MS = 600;
export const DRAG_MOVE_MS = 400;
export const SWIPE_MS = 220;
// The bottom edge of an iPhone: a finger that starts here and rises is the system's Home gesture, which the automation cannot inject, so it is the Home button.
export const EDGE = 0.05;
export const EDGE_RISE = 0.15;
export const FINGER = { down: 'up', up: 'down', left: 'right', right: 'left' };
export const NO_BUTTON = {
  back: 'O iOS não tem botão Voltar: toque no botão Voltar que o app mostra na tela.',
  apps: 'O iOS não tem uma tecla de apps recentes que o Runner consiga apertar.',
  volumeup: 'O Simulador do iOS não tem botões de volume: o WebDriverAgent só aperta início.',
  volumedown: 'O Simulador do iOS não tem botões de volume: o WebDriverAgent só aperta início.',
  tab: 'A tecla Tab só existe com teclado de hardware, e o Simulador do iOS usa o do software.',
};
/** The share of the screen, from the top, that a notification banner can cover. */
export const BANNER_SHARE = 0.2;
/** While a banner slides in, iOS says for about 200 ms that the app is on top again: the top counts as free only when two looks this far apart agree. */
export const BANNER_ARRIVING_MS = 250;
/** Looks at a field that still shows what it had before the text is taken for lost: a slow page updates it a little later. */
export const TYPED_LOOKS = 3;
export const ALERT_BUTTON = 'SystemAlertButton';
export const TYPED_KEYS = { enter: '\n', delete: '\b' };
export const GUARDED = ['observe', 'tap', 'long_press', 'dismissKeyboard', 'type', 'clear', 'scroll', 'swipe', 'drag', 'press'];
