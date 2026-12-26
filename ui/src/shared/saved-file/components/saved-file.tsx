import { invoke } from '../../runner/model/runner';
import { useBrief } from '../../timing/hooks/use-brief';
import { FolderOpen } from 'lucide-react';
import { iconSize } from '../../icons/components/icons';
import { PIECE } from '../constants/saved-file.constants.ts';
import type { Saved } from '../types/saved-file.types';

/** Saves bytes in the Runner's folder through the core (recording.append, then recording.save) and says where they went. */
export async function saveFile(sessionId: string | undefined, extension: 'png' | 'md', name: string, bytes: Uint8Array): Promise<Saved> {
  const id = crypto.randomUUID(), owner = sessionId ? { sessionId } : {};
  for (let at = 0; at < bytes.length; at += PIECE) await invoke('recording.append', { ...owner, id, extension, name, bytes: bytes.subarray(at, at + PIECE) });
  return await invoke('recording.save', { ...owner, id, extension, name }) as Saved;
}

/** What was saved lasts a few seconds on screen, like the other notices. */
export function useSaved() {
  return useBrief<Saved | null>(null, 10000);
}

/** Shows the file in the system's folder; a folder that cannot be opened has nothing to say. */
export const revealFile = (path: string) => { void invoke('files.reveal', { path }).catch(() => {}); };

/** "Salvo em <pasta>" with the action that shows the file there. */
export function SavedNotice({ saved }: { saved: Saved }) {
  return <p className="hint saved-notice" role="status" data-testid="saved-notice">{saved.steps ? 'Vídeo e passo a passo salvos em ' : 'Salvo em '}{saved.folder}{' '}
    <button type="button" className="link" onClick={() => revealFile(saved.file)}><FolderOpen size={iconSize.sm} aria-hidden="true" />Mostrar na pasta</button></p>;
}
