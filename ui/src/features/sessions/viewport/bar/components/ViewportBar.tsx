import { Monitor, RotateCwSquare, Trash2 } from 'lucide-react';
import { iconSize } from '../../../../../shared/icons/constants/icons.constants';
import { deviceOf } from '../model/viewport-size';
import { useViewport } from '../hooks/use-viewport';
import { catalog, zooms } from '../../saved/model/viewport-memory';
import { FREE, RESPONSIVE } from '../../saved/constants/viewport-memory.constants.ts';
import type { CustomDevice, Zoom } from '../../saved/types/viewport-memory.types';
import { ViewportName } from '../../saved/components/ViewportName';
import { ViewportSize } from './ViewportSize';
import { groups } from '../constants/viewport-groups.constants';

/** Browser size like Chrome's device mode: a device from the catalog (or numbers of one's own), turned or not, at a zoom, switched on the open page without reloading it. */
export function ViewportBar({ sessionId, project }: { sessionId: string; project: string }) {
  const { choice, device, size, error, apply, applied } = useViewport(sessionId, project);
  const dpr = device?.dpr ?? 1;
  const pick = (id: string) => {
    const base = deviceOf(choice, id);
    void apply({ ...choice, device: id, rotated: false, ...(base ? { width: base.width, height: base.height } : {}) });
  };
  const save = (name: string) => {
    const added: CustomDevice = { id: `custom-${Date.now().toString(36)}`, name, ...size, dpr };
    void apply({ ...choice, custom: [...choice.custom, added], device: added.id, rotated: false, ...size });
  };
  const remove = () => void apply({ ...choice, custom: choice.custom.filter(item => item.id !== choice.device), device: RESPONSIVE });
  return <div className="viewport-bar" role="toolbar" aria-label="Tamanho da página" data-testid="viewport-bar">
    <label className="viewport-field"><span className="sr-only">Aparelho</span><Monitor size={iconSize.md} aria-hidden="true" />
      <select value={choice.device} aria-label="Aparelho" onChange={event => pick(event.target.value)}>
        <option value={FREE}>Janela inteira</option>
        <option value={RESPONSIVE}>Responsivo</option>
        {groups.map(group => <optgroup key={group} label={group}>{catalog.filter(item => item.group === group).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</optgroup>)}
        {choice.custom.length > 0 && <optgroup label="Meus aparelhos">{choice.custom.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</optgroup>}
      </select>
    </label>
    {choice.device !== FREE && <>
      <ViewportSize size={size} onSize={next => void apply({ ...choice, device: RESPONSIVE, rotated: false, ...next })} />
      <button type="button" className="ghost" aria-label="Girar" title="Girar o aparelho" onClick={() => void apply({ ...choice, rotated: !choice.rotated })}><RotateCwSquare size={iconSize.md} aria-hidden="true" /></button>
      <label className="viewport-field"><span className="sr-only">Zoom</span>
        <select value={choice.zoom} aria-label="Zoom" onChange={event => void apply({ ...choice, zoom: event.target.value as Zoom })}>
          {zooms.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
        </select>
      </label>
      <span className="viewport-dpr" title="Densidade de pixels do aparelho">DPR {dpr}</span>
      {choice.custom.some(item => item.id === choice.device)
        ? <button type="button" className="ghost" onClick={remove}><Trash2 size={iconSize.md} aria-hidden="true" />Remover</button>
        : <ViewportName onSave={save} />}
      {!applied && <button type="button" className="primary" onClick={() => void apply(choice)} title="Abre a janela do navegador neste tamanho">Aplicar</button>}
    </>}
    {error && <span className="viewport-error" role="alert">{error}</span>}
  </div>;
}
