import type { Observe } from '../constants/session-observe.constants';

let last: Observe = 'logs';
/** The tab the person was on stays when another session opens. */
export const lastTab = () => last;
export const keepTab = (tab: Observe) => { last = tab; };
