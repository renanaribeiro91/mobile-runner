// @ts-check
import { ALERT_BUTTON } from '../native/ios-native.constants.mjs';

/** The system alert is not in the app's tree: it is placed in the middle of the screen with its buttons stacked, and a button is pressed by its name (see `tap`). */
export function alertNode(/** @type {{ text: string, buttons: string[] }} */ alert, /** @type {{ w: number, h: number }} */ screen) {
  const box = { x: Math.round(screen.w * 0.15), y: Math.round(screen.h * 0.35), w: Math.round(screen.w * 0.7), h: Math.round(screen.h * 0.3) };
  const rows = Math.max(alert.buttons.length, 1), top = box.y + Math.round(box.h * 0.4), row = Math.round(box.h * 0.6 / rows);
  const buttons = alert.buttons.map((name, at) => ({ role: 'button', name, rect: { x: box.x, y: top + at * row, w: box.w, h: row }, source: 'native', state: { system: true, dialog: true }, actions: ['tap'], cls: ALERT_BUTTON, children: [] }));
  return { role: 'dialog', name: alert.text || 'Alerta do sistema', rect: box, source: 'native', state: {}, actions: [], cls: 'SystemAlert', children: buttons };
}
