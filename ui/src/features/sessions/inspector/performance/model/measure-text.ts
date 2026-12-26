import { bytesText } from '../../../../../../../src/shared/domain/values/size/bytes.mjs';
import { NONE } from '../constants/performance-panel.constants.ts';

export const memory = (value?: number) => value === undefined ? NONE : bytesText(value);
export const ms = (seconds?: number) => seconds === undefined ? NONE : `${Math.round(seconds * 1000)} ms`;
export const count = (value?: number) => value === undefined ? NONE : value.toLocaleString('pt-BR');
