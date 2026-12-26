import type { Saved } from '../../../../shared/saved-file/types/saved-file.types';

export type Recording = {
  stream: MediaStream; mimeType: string; owner: { sessionId?: string }; name: string;
  /** `stopped`: nothing more is recorded. `done`: the file is closed and another recording may start. */
  onStop: { stopped: () => void; done: () => void };
  setNotice: (text: string) => void; setSaved: (saved: Saved) => void;
};
