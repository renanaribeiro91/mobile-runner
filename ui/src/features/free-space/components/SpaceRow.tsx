import { bytesText } from '../../../../../src/shared/domain/values/bytes.mjs';
import type { CleanupItem } from '../../../../../src/shared/domain/values/disk-groups.mjs';
import type { Kept, Measure } from '../model/free-space.types';
import { sized, sum } from '../model/usage';

type Row = { item: CleanupItem; usage: Record<string, Measure>; kept: Kept[]; names: Record<string, string>; chosen: boolean; busy: boolean; onChoose: (id: string, on: boolean) => void };

/** One thing the Runner holds: how much, what happens after it goes and what stays. Nothing shows when there is nothing to say. */
export function SpaceRow({ item, usage, kept, names, chosen, busy, onChoose }: Row) {
  const measures = item.groups.map(group => usage[group]), entries = measures.map(sized);
  const pending = measures.some(measure => measure === undefined), unmeasured = measures.some(measure => measure && 'failure' in measure);
  const bytes = sum(item, usage, 'bytes');
  const freed = sum(item, usage, 'freed'), freeable = freed > 0;
  const blocked = !freeable && entries.some(entry => entry?.blocked === 'live-session');
  const emulatorOn = !freeable && entries.some(entry => entry?.blocked === 'in-use');
  // Only what can go is listed: an item held by a running session or emulator stays, saying when it frees up.
  if (!pending && !unmeasured && !(bytes && (freeable || blocked || emulatorOn))) return null;
  const keptNote = item.id === 'copies' ? kept.map(copy => `Fica: ${names[copy.repositoryId]?.trim() || 'Projeto'}, ${copy.reason === 'UNSAVED' ? 'tem alterações suas' : 'em uso por uma sessão'}.`).join(' ') : '';
  const waitEmulator = emulatorOn && !blocked && 'Fica disponível quando o emulador desligar.';
  const partial = item.id !== 'copies' && freeable && freed < bytes && `${bytesText(bytes - freed)} em uso ficam.`;
  const size = pending ? 'Calculando…' : unmeasured ? 'Não medido' : bytesText(bytes);
  const detail = [item.what, item.effect, partial, keptNote, waitEmulator].filter(Boolean).join(' ');
  return <li>
    <label className="check-line"><input type="checkbox" checked={freeable && chosen} disabled={!freeable || busy}
        onChange={event => onChoose(item.id, event.target.checked)} />{item.name}</label>
    <strong>{size}</strong>
    <small className="hint">{detail}</small>
  </li>;
}
