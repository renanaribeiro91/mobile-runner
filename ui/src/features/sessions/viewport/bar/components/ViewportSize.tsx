import { useState } from 'react';
import type { Size } from '../types/use-viewport.types';
import { MIN, MAX } from '../constants/viewport-size.constants.ts';
import type { Axis } from '../types/viewport-size.types';

const clamp = (value: number) => Math.min(MAX, Math.max(MIN, Math.round(value) || MIN));

/** The page's width and height in numbers. A typed number is taken on Enter or on leaving the field, and only when it changes the size: passing through keeps the device. */
export function ViewportSize({ size, onSize }: { size: Size; onSize: (size: Size) => void }) {
  const [draft, setDraft] = useState<{ axis: Axis; value: string } | null>(null);
  const commit = () => {
    if (!draft) return;
    const { axis, value } = draft, next = value.trim() === '' ? size[axis] : clamp(Number(value));
    setDraft(null);
    if (next !== size[axis]) onSize({ ...size, [axis]: next });
  };
  const measure = (axis: Axis, label: string) => <input type="number" inputMode="numeric" min={MIN} max={MAX} aria-label={label} value={draft?.axis === axis ? draft.value : size[axis]}
    onChange={event => setDraft({ axis, value: event.target.value })} onBlur={commit} onKeyDown={event => { if (event.key === 'Enter') commit(); else if (event.key === 'Escape') setDraft(null); }} />;
  return <fieldset className="viewport-size"><legend className="sr-only">Medidas em pixels</legend>
    {measure('width', 'Largura')}
    <span aria-hidden="true">×</span>
    {measure('height', 'Altura')}
  </fieldset>;
}
