export type DeviceState = 'ATTACHED' | 'BOOTABLE' | 'IMAGE_MISSING' | 'DISCONNECTED' | 'UNAVAILABLE' | 'UNAUTHORIZED' | 'OFFLINE' | 'CONNECTING' | 'NO_PERMISSIONS';
export type Device = { id: string; name: string; state: DeviceState; physical?: boolean; created?: boolean; connection?: 'usb' | 'wifi'; view?: { available: boolean; reason?: string } };
export type Checked = { platform: 'android' | 'ios'; appId: string | null; name: string; problem: string | null };
export type Platform = 'android' | 'ios';
/** The file chosen and where it goes. `asked` is the compatibility check it waits for: the answer to an older one is dropped. `appName` is the name the app shows, as the check reads it from the file: the same the list of installs shows. */
export type FileChoice = { platform: Platform; file: string; devices: Device[] | null; listFailed: boolean; listError?: unknown; device: string; asked: number; checking: boolean; appName: string; problem: string };
