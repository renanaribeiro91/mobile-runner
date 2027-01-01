import type { Phone, SavedPhone } from '../../domain/mirroring/mirrored-phones.mjs';

export type Stream = { stop: () => void };
export type Ending = { reason?: string, detail?: string, painted?: boolean, moved?: boolean };
export type Shown = { phone: Phone, stopped: boolean, finish?: (ending: Ending) => void, wake?: () => void };

export type MirrorSources = {
  list: (how?: { look?: boolean }) => Promise<Phone[]>,
  androidStream: (id: string, emit: (frame: any) => void) => Promise<Stream>,
  directStream: (id: string, emit: (frame: any) => void) => Stream,
  cableStream: (name: string, emit: (frame: any) => void) => Stream,
  wifiStream: (phone: { id: string, name: string }, emit: (frame: any) => void) => Stream,
  post: (id: string, frame: any) => void,
};

/** The phones already shown on this computer. */
export type SavedPhones = { list: () => Promise<SavedPhone[]>, add: (phone: SavedPhone) => Promise<unknown>, forget: (id: string) => Promise<unknown> };

/** What every part of the mirror shares: the sources, what is on the screen and what the last looks found. */
export type Mirror = MirrorSources & {
  reach: (id: string) => Promise<boolean>,
  wait: (ms: number) => Promise<unknown>,
  saved: SavedPhones,
  shown: Map<string, Shown>,
  /** Phones asked for and still being looked for: taking one off drops its request. */
  asking: Map<string, object>,
  /** What the last look found: showing a phone the person has just seen in the list does not look again. */
  seen: Phone[],
  /** Every phone that was ready once: one that is away when its page comes back is waited for. */
  known: Map<string, Phone>,
};
