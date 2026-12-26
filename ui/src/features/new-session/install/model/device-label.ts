import type { DeviceState } from '../types/install-file.types';

const notes: Record<DeviceState, string> = { ATTACHED: ' (conectado)', BOOTABLE: ' (liga sozinho)', IMAGE_MISSING: ' (emulador não instalado)', DISCONNECTED: '', UNAVAILABLE: ' (sem conexão)', UNAUTHORIZED: ' (toque em Permitir no celular)', OFFLINE: ' (sem conexão)', CONNECTING: ' (conectando)', NO_PERMISSIONS: ' (libere o USB no Linux)' };
export const deviceNote = (state: DeviceState) => notes[state] ?? '';
/** The device name with how it is connected right now (a phone moved from the cable to Wi-Fi is the same phone). */
export const deviceLabel = (device: { name: string; connection?: 'usb' | 'wifi' }) => device.connection ? `${device.name} (${device.connection === 'usb' ? 'USB' : 'Wi-Fi'})` : device.name;
export const deviceUsable = (state: DeviceState) => !['IMAGE_MISSING', 'UNAVAILABLE', 'UNAUTHORIZED', 'OFFLINE', 'CONNECTING', 'NO_PERMISSIONS'].includes(state);
