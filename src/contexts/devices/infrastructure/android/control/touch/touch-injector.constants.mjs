// @ts-check
/** What the phone's server is asked for when it is there only for touch: no video and no clipboard sync. */
export const TOUCH_OPTIONS = ['video=false', 'control=true', 'clipboard_autosync=false'];
// scrcpy v5.0.1: server/.../control/ControlMessage.java (TYPE_INJECT_TOUCH_EVENT = 2) and ControlMessageReader.parseInjectTouchEvent / parsePosition.
export const TYPE_INJECT_TOUCH_EVENT = 2;
export const ACTION = { down: 0, up: 1, move: 2, cancel: 3 };
// Any id but -1 (the mouse) is a finger for the server.
export const FINGER_ID = -2n;
export const MESSAGE_BYTES = 32;
