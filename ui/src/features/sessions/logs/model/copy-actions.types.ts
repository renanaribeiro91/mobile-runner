import type { ComponentType } from 'react';

export type CopyAction = { id: string; label: string; Icon: ComponentType<{ size?: number; 'aria-hidden'?: boolean }>; /** Null: nothing to copy yet (the button is off). A function is called when the button is used, so a formatted text is only worked out then. */
  text: string | null | (() => string | null) };
