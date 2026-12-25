// @ts-check
export const REMOTE_JAR = '/data/local/tmp/mobile-runner-scrcpy.jar';
export const SERVER_CLASS = 'com.genymobile.scrcpy.Server';
export const CONNECT_ATTEMPTS = 60;
export const CONNECT_RETRY_MS = 100;
export const DUMMY_BYTE_MS = 1500;
export const OUTPUT_TAIL = 300;
// scrcpy v5.0.1: server/.../control/ControlMessage.java (TYPE_INJECT_TOUCH_EVENT = 2) and ControlMessageReader.parseInjectTouchEvent / parsePosition.
export const TYPE_INJECT_TOUCH_EVENT = 2;
export const ACTION = { down: 0, up: 1, move: 2, cancel: 3 };
// Any id but -1 (the mouse) is a finger for the server.
export const FINGER_ID = -2n;
export const MESSAGE_BYTES = 32;
