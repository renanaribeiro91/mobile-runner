import type { Phone } from '../types/phone.types';

export const connectionOf = (phone: Phone) => phone.connection === 'usb' ? 'USB' : phone.connection === 'wifi' ? 'Wi-Fi' : '';
