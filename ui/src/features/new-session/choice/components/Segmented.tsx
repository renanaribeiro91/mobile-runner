import type { AppWindow } from 'lucide-react';
import { Hint } from '../../../../shared/text/components/Hint';

export function Segmented({ name, label, hint, note, options, value, onChange }: {
  name: string; label: string; hint?: string; note?: string; options: { value: string; label: string; icon?: typeof AppWindow; disabled?: boolean; reason?: string }[]; value: string; onChange(value: string): void;
}) {
  return <fieldset>
    <legend>{label}{hint && <Hint text={hint} label={label} />}</legend>
    <div className="segmented">
      {options.map(option => {
        const Icon = option.icon;
        return <label key={option.value} title={option.disabled ? option.reason : undefined} data-checked={value === option.value} data-disabled={option.disabled || undefined}>
          <input type="radio" name={name} value={option.value} checked={value === option.value} disabled={option.disabled} onChange={() => onChange(option.value)} />
          {Icon && <Icon size={16} aria-hidden="true" />}{option.label}</label>;
      })}
    </div>
    {note && <p className="hint">{note}</p>}
  </fieldset>;
}
