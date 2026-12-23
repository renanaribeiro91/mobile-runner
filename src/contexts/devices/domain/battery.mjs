// @ts-check
/** Below this a phone that is not charging may turn off in the middle of a run. */
export const LOW_BATTERY = 30;
/** @typedef {{ level: number, charging: boolean }} Battery */

/** @param {number} level @param {boolean} charging @returns {Battery | undefined} */
const battery = (level, charging) => Number.isFinite(level) && level >= 0 && level <= 100 ? { level: Math.round(level), charging } : undefined;

/** From `dumpsys battery`. @param {string} text */
export const androidBattery = text => battery(Number(/^\s*level:\s*(\d+)/m.exec(text)?.[1] ?? NaN), /^\s*(?:AC|USB|Wireless|Dock) powered:\s*true/m.test(text));

/** From WebDriverAgent: `level` goes from 0 to 1 and `state` is iOS's own (2 charging, 3 full; 0 is "unknown", with no level to trust). @param {any} value */
export const iosBattery = value => value?.state ? battery(Number(value.level) * 100, value.state >= 2) : undefined;

/** The warning of a phone about to run out; undefined when there is nothing to say. @param {Battery | undefined} read */
export const lowBatteryText = read => read && !read.charging && read.level < LOW_BATTERY ? `O celular está com ${read.level}% de bateria e fora do carregador. Ligue o cabo para ele não desligar no meio do uso.` : undefined;
