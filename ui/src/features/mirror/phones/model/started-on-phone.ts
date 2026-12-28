import type { Phone } from '../types/phone.types';

/** An iPhone with no cable is started on the iPhone itself: Apple lets nothing else start it. */
export const startedOnPhone = (phone: Phone) => phone.platform === 'ios' && phone.connection === 'wifi' && phone.ready;
