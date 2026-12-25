export type DeviceState = 'ATTACHED' | 'BOOTABLE' | 'IMAGE_MISSING' | 'DISCONNECTED' | 'UNAVAILABLE' | 'UNAUTHORIZED' | 'OFFLINE' | 'CONNECTING' | 'NO_PERMISSIONS';
export type Device = { id: string; name: string; state: DeviceState; created?: boolean; connection?: 'usb' | 'wifi'; view?: { available: boolean; reason?: string } };
export type Checked = { platform: 'android' | 'ios'; appId: string | null; name: string; problem: string | null };
export type Platform = 'android' | 'ios';
