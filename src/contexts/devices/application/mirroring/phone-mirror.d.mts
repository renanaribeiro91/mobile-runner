import type { Phone } from '../../domain/mirroring/mirrored-phones.mjs';
import type { IphoneView } from '../../domain/identity/iphone/iphone-view.mjs';

export type Stream = { stop: () => void };
export type PhoneAgent = { screen: () => Promise<any>, stop: (options?: { keep?: boolean }) => Promise<unknown> | void };
export type Ending = { reason?: string, detail?: string, painted?: boolean, moved?: boolean };
export type Shown = { phone: Phone, stopped: boolean, automatorFailed?: boolean, view?: IphoneView, agent?: PhoneAgent, finish?: (ending: Ending) => void, wake?: () => void };

export type MirrorSources = {
  list: () => Promise<Phone[]>,
  androidStream: (id: string, emit: (frame: any) => void) => Promise<Stream>,
  sessionAgent: (id: string) => PhoneAgent | undefined,
  createAgent: (id: string) => PhoneAgent,
  cableStream: (name: string, emit: (frame: any) => void) => Stream,
  agentStream: (options: any) => Stream,
  mirroringStream: (emit: (frame: any) => void) => Stream,
  post: (id: string, frame: any) => void,
};

/** What every part of the mirror shares: the sources, what is on the screen and what the last looks found. */
export type Mirror = MirrorSources & {
  automatorAllowed: () => boolean,
  reach: (id: string) => Promise<boolean>,
  wait: (ms: number) => Promise<unknown>,
  shown: Map<string, Shown>,
  /** Phones asked for and still being looked for: taking one off drops its request. */
  asking: Map<string, object>,
  /** What the last look found: showing a phone the person has just seen in the list does not look again. */
  seen: Phone[],
  /** Every phone that was ready once: one that is away when its page comes back is waited for. */
  known: Map<string, Phone>,
};
