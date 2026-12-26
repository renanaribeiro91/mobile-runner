import type { CleanupItem } from '../../../../../src/shared/domain/values/size/disk-groups.constants.mjs';
import { bytesText } from '../../../../../src/shared/domain/values/size/bytes.mjs';
import { ConfirmDialog } from '../../../shared/choice/components/ConfirmDialog';
import { STAYS } from '../constants/free-space.constants.ts';
import { sum } from '../model/usage';
import type { Usage } from '../types/free-space.types';

/** What goes and what happens after it, item by item: nothing is cleared before this. */
export function SpaceConfirm({ open, label, picked, groups, onConfirm, onCancel }: { open: boolean; label: string; picked: CleanupItem[]; groups: Usage['groups']; onConfirm: () => void; onCancel: () => void }) {
  return <ConfirmDialog open={open} title={`${label}?`} confirmLabel={label} onConfirm={onConfirm} onCancel={onCancel}>
    <div className="free-space-confirm">
      <ul className="free-space-groups" aria-label="O que será apagado">{picked.map(item => <li key={item.id}><span className="free-space-name">{item.name}</span><strong>{bytesText(sum(item, groups, 'freed'))}</strong><small className="hint">{item.effect}</small></li>)}</ul>
      <p className="hint">{STAYS}</p>
      <p>Não dá para desfazer.</p>
    </div>
  </ConfirmDialog>;
}
