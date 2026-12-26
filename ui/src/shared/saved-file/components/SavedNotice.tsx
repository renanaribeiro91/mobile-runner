import { FolderOpen } from 'lucide-react';
import { iconSize } from '../../icons/constants/icons.constants';
import type { Saved } from '../types/saved-file.types';
import { revealFile } from '../model/save-file';

/** "Salvo em <pasta>" with the action that shows the file there. */
export function SavedNotice({ saved }: { saved: Saved }) {
  return <p className="hint saved-notice" role="status" data-testid="saved-notice">{saved.steps ? 'Vídeo e passo a passo salvos em ' : 'Salvo em '}{saved.folder}{' '}
    <button type="button" className="link" onClick={() => revealFile(saved.file)}><FolderOpen size={iconSize.sm} aria-hidden="true" />Mostrar na pasta</button></p>;
}
