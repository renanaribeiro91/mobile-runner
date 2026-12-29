import type { Phone } from '../types/phone.types';

/** An iPhone with no cable whose own screen the computer cannot open (before iOS 27) is started on the iPhone itself. */
export const startedOnPhone = (phone: Phone) => phone.platform === 'ios' && phone.connection === 'wifi' && !phone.direct && phone.ready;
