import type { ReactElement } from 'react';

/** What the session's action bar needs from the device area: it owns the picture, the bar owns the buttons. */
export type DeviceControls = { canCapture: boolean; capture(): void; canRecord: boolean; recording: boolean; elapsed: number; toggleRecording(): void; powerOff?(): void };
export type Props = {
  fileName?: string; sessionId: string; deviceName?: string; deviceOs?: string; ios?: boolean; kind: string; emulator?: boolean; simulator?: boolean; canStartOver?: boolean; badge?: ReactElement | false; note?: ReactElement | false; onControls?: (controls: DeviceControls | null) => void; onLive?: (live: boolean) => void;
  /** The app is not on it yet: the device is only looked at. */
  preview?: boolean;
  /** While true the pointer picks an element of the app's page instead of touching the device. */
  picking?: boolean; onPickEnd?: () => void
};
