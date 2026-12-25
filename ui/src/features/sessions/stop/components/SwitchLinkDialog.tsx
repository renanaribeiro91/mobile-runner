import { ConfirmDialog } from '../../../../shared/components/confirm';
import type { LinkSource } from '../../shared/model/session.types';

export type LinkSwitch = { sessionId: string; repositoryId: string; label: string; source: LinkSource };

/** Changing where the app gets a linked project from reloads it: said before, never after. */
export function SwitchLinkDialog({ change, onCancel, onConfirm }: { change: LinkSwitch | null; onCancel: () => void; onConfirm: (change: LinkSwitch) => void }) {
  const published = change?.source === 'published';
  return <ConfirmDialog open={!!change} title={published ? 'Usar o endereço publicado?' : 'Voltar para o seu código?'} confirmLabel="Trocar" confirmTone="primary" onCancel={onCancel} onConfirm={() => { if (change) onConfirm(change); }}>
    {published
      ? <p>O app vai recarregar com {change?.label} publicado (cerca de 1 min, sem reinstalar no aparelho). A sessão de {change?.label} continua rodando; pare-a se não for mais usar.</p>
      : <p>O app vai recarregar com o seu código de {change?.label} (cerca de 1 min, sem reinstalar no aparelho). Se a sessão de {change?.label} estiver parada, ela inicia de novo.</p>}
  </ConfirmDialog>;
}
