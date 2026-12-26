import { Search } from 'lucide-react';

export function HelpSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <label className="help-search"><Search size={18} aria-hidden="true" /><span className="help-sr-only">Buscar nos guias</span>
    <input type="search" placeholder="Buscar nos guias" value={value} onChange={event => onChange(event.target.value)} />
  </label>;
}
