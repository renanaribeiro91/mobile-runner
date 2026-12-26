// @ts-check
import { UNITS } from './bytes.constants.mjs';

const number = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

/** A size as people read it: "812 B", "3,4 KB", "42 MB", "9,8 GB". @param {number} value */
export const bytesText = value => {
  let unit = 0, amount = value;
  while (amount >= 1024 && unit < UNITS.length - 1) { amount /= 1024; unit++; }
  return `${number.format(unit === UNITS.length - 1 || amount < 10 ? amount : Math.round(amount))} ${UNITS[unit]}`;
};
