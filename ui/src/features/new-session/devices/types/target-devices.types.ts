import type { Device, Selection } from '../../choice/types/session-choice.types';

/** The devices of one platform, as last read. */
export type DeviceReading = { platform: Selection['platform']; devices: Device[]; failed: boolean; error?: unknown };
