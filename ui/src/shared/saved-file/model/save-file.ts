import { ask, invoke } from '../../runner/model/runner';
import { PIECE } from '../constants/saved-file.constants.ts';
import type { Saved } from '../types/saved-file.types';

/** Saves bytes in the Runner's folder through the core (recording.append, then recording.save) and says where they went. */
export async function saveFile(sessionId: string | undefined, extension: 'png' | 'md', name: string, bytes: Uint8Array): Promise<Saved> {
  const id = crypto.randomUUID(), owner = sessionId ? { sessionId } : {};
  for (let at = 0; at < bytes.length; at += PIECE) await invoke('recording.append', { ...owner, id, extension, name, bytes: bytes.subarray(at, at + PIECE) });
  return await ask<Saved>('recording.save', { ...owner, id, extension, name });
}

/** Shows the file in the system's folder; a folder that cannot be opened has nothing to say. */
export const revealFile = (path: string) => { void invoke('files.reveal', { path }).catch(() => {}); };
