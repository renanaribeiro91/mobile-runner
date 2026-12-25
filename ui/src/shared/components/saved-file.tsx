import { invoke } from '../runner/runner';
import { useEffect, useState } from 'react';
import { FolderOpen } from 'lucide-react';
import { iconSize } from './icons';

export type Saved = { name: string; folder: string; file: string; steps?: string };
/** Each piece goes to the core under its 16 MiB cap. */
const PIECE = 8 * 1024 * 1024;

/** Saves bytes in the Runner's folder through the core (recording.append, then recording.save) and says where they went. */
export async function saveFile(sessionId: string | undefined, extension: 'png' | 'md', name: string, bytes: Uint8Array): Promise<Saved> {
  const id = crypto.randomUUID(), owner = sessionId ? { sessionId } : {};
  for (let at = 0; at < bytes.length; at += PIECE) await invoke('recording.append', { ...owner, id, extension, name, bytes: bytes.subarray(at, at + PIECE) });
  return await invoke('recording.save', { ...owner, id, extension, name }) as Saved;
}

/** What was saved lasts a few seconds on screen, like the other notices. */
export function useSaved() {
  const [saved, setSaved] = useState<Saved | null>(null);
  useEffect(() => { if (!saved) return; const timer = setTimeout(() => setSaved(null), 10000); return () => clearTimeout(timer); }, [saved]);
  return [saved, setSaved] as const;
}

/** "Salvo em <pasta>" with the action that shows the file there. */
export function SavedNotice({ saved }: { saved: Saved }) {
  return <p className="hint saved-notice" role="status" data-testid="saved-notice">{saved.steps ? 'Vídeo e passo a passo salvos em ' : 'Salvo em '}{saved.folder}{' '}
    <button type="button" className="link" onClick={() => { void invoke('files.reveal', { path: saved.file }).catch(() => {}); }}><FolderOpen size={iconSize.sm} aria-hidden="true" />Mostrar na pasta</button></p>;
}
