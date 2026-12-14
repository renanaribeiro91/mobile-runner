import { useEffect, useRef, useState } from 'react';
import { Check, Monitor, Plus, RotateCw, Trash2 } from 'lucide-react';
import { iconSize } from '../icons';
import { messageFor, errorOf } from '../../runner-error';
import { FREE, RESPONSIVE, catalog, initial, recallViewport, rememberViewport, zooms, type CustomDevice, type Preset, type ViewportChoice, type Zoom } from './viewport-memory';

const groups = [...new Set(catalog.map(item => item.group))];
const clamp = (value: number) => Math.min(10000, Math.max(200, Math.round(value) || 200));

/** The size the page is shown at, from the person's choice: the device (or free numbers), turned or not. */
function sizeOf(choice: ViewportChoice, device: Preset | CustomDevice | undefined) {
  const base = device ?? choice;
  const [width, height] = choice.rotated ? [base.height, base.width] : [base.width, base.height];
  return { width, height };
}

/** Browser size like Chrome's device mode: a device from the catalog (or numbers of one's own), turned or not, at a zoom, switched on the open page without reloading it. */
export function ViewportBar({ sessionId, project }: { sessionId: string; project: string }) {
  const [choice, setChoice] = useState<ViewportChoice>(() => recallViewport(project));
  const [applied, setApplied] = useState(false);
  const [error, setError] = useState('');
  const [naming, setNaming] = useState(false);
  const name = useRef<HTMLInputElement>(null);
  useEffect(() => { if (naming) name.current?.focus(); }, [naming]);

  const device = catalog.find(item => item.id === choice.device) ?? choice.custom.find(item => item.id === choice.device);
  const size = sizeOf(choice, device);
  const dpr = device?.dpr ?? 1;

  async function apply(next: ViewportChoice) {
    setChoice(next);
    rememberViewport(project, next);
    const picked = catalog.find(item => item.id === next.device) ?? next.custom.find(item => item.id === next.device);
    try {
      if (next.device === FREE) await window.runner.invoke('device.viewport', { sessionId, reset: true, window: 'maximize' });
      else {
        const { width, height } = sizeOf(next, picked);
        const preset = catalog.some(item => item.id === next.device) ? { preset: next.device } : { deviceScaleFactor: picked?.dpr ?? 1, mobile: Boolean(picked), touch: Boolean(picked) };
        await window.runner.invoke('device.viewport', { sessionId, window: 'restore', params: { ...preset, width, height, ...(next.zoom === 'fit' ? { fit: true } : { scale: Number(next.zoom) }) } });
      }
      setApplied(true); setError('');
    } catch (failure) { setApplied(false); setError(messageFor(errorOf(failure).code)); }
  }

  const pick = (id: string) => {
    const base = catalog.find(item => item.id === id) ?? choice.custom.find(item => item.id === id);
    void apply({ ...choice, device: id, rotated: false, ...(base ? { width: base.width, height: base.height } : {}) });
  };
  const typed = (axis: 'width' | 'height', value: string) => ({ ...choice, device: RESPONSIVE, rotated: false, width: size.width, height: size.height, [axis]: Number(value) || 0 });
  const resize = (axis: 'width' | 'height', value: string) => void apply(typed(axis, String(clamp(Number(value)))));
  const save = (title: string) => {
    const label = title.trim();
    if (!label) return;
    const added: CustomDevice = { id: `custom-${Date.now().toString(36)}`, name: label.slice(0, 40), width: size.width, height: size.height, dpr: 1 };
    setNaming(false);
    void apply({ ...choice, custom: [...choice.custom, added], device: added.id, rotated: false, width: added.width, height: added.height });
  };
  const remove = () => void apply({ ...choice, custom: choice.custom.filter(item => item.id !== choice.device), device: RESPONSIVE });
  const isCustom = choice.custom.some(item => item.id === choice.device);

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
      <fieldset className="viewport-size"><legend className="sr-only">Medidas em pixels</legend>
        <input type="number" inputMode="numeric" min={200} max={10000} aria-label="Largura" value={size.width} onChange={event => setChoice(typed('width', event.target.value))} onBlur={event => resize('width', event.target.value)} onKeyDown={event => { if (event.key === 'Enter') resize('width', event.currentTarget.value); }} />
        <span aria-hidden="true">×</span>
        <input type="number" inputMode="numeric" min={200} max={10000} aria-label="Altura" value={size.height} onChange={event => setChoice(typed('height', event.target.value))} onBlur={event => resize('height', event.target.value)} onKeyDown={event => { if (event.key === 'Enter') resize('height', event.currentTarget.value); }} />
      </fieldset>
      <button type="button" className="ghost" aria-label="Girar" title="Girar o aparelho" onClick={() => void apply({ ...choice, rotated: !choice.rotated })}><RotateCw size={iconSize.md} aria-hidden="true" /></button>
      <label className="viewport-field"><span className="sr-only">Zoom</span>
        <select value={choice.zoom} aria-label="Zoom" onChange={event => void apply({ ...choice, zoom: event.target.value as Zoom })}>
          {zooms.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
        </select>
      </label>
      <span className="viewport-dpr" title="Densidade de pixels do aparelho">DPR {dpr}</span>
      {isCustom
        ? <button type="button" className="ghost" onClick={remove}><Trash2 size={iconSize.md} aria-hidden="true" />Remover</button>
        : !naming && <button type="button" className="ghost" onClick={() => setNaming(true)}><Plus size={iconSize.md} aria-hidden="true" />Salvar aparelho</button>}
      {naming && <form className="viewport-name" onSubmit={event => { event.preventDefault(); save(name.current?.value ?? ''); }}>
        <input ref={name} type="text" aria-label="Nome do aparelho" placeholder="Nome do aparelho" maxLength={40} onKeyDown={event => { if (event.key === 'Escape') setNaming(false); }} />
        <button type="submit" aria-label="Guardar"><Check size={iconSize.md} aria-hidden="true" /></button>
      </form>}
    </>}
    {choice.device !== initial.device && !applied && <button type="button" className="primary" onClick={() => void apply(choice)} title="Abre a janela do navegador neste tamanho">Aplicar</button>}
    {error && <span className="viewport-error" role="alert">{error}</span>}
  </div>;
}
