import { type ReactNode } from 'react';
import { Copy } from 'lucide-react';
import { CopyActions } from '../../copy/components/CopyActions';
import type { FacetKey } from '../../../reading/types/log-model.types';
import { FacetButtons } from './FacetButtons';

/** One field of an event: its name in grey, its value as it came (long text wraps), a copy button for the pure value and, where it makes sense, the two filters. They show on hover and with the keyboard. */
export function Field({ label, value, onFail, facet, children }: { label: string; value: string; onFail: () => void; facet?: { key: FacetKey; value: string }; children?: ReactNode }) {
  return <div className="log-field">
    <dt>{label}</dt>
    <dd><span className="log-field-value">{children ?? value}</span>
      <span className="log-field-tools">
        <CopyActions label={`Copiar ${label}`} onFail={onFail} actions={[{ id: label, label: `Copiar ${label}`, Icon: Copy, text: value }]} />
        {facet && <FacetButtons label={label} facet={facet} />}
      </span></dd>
  </div>;
}
