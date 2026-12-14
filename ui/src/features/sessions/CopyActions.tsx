import { type ComponentType, useEffect, useState } from 'react';
import { Check } from 'lucide-react';

export type CopyAction = { id: string; label: string; Icon: ComponentType<{ size?: number; 'aria-hidden'?: boolean }>; text: string | null };

/** The one group of copy buttons every expanded row carries: icon only, named by aria-label and tooltip, "Copiado" for two seconds. */
export function CopyActions({ actions, onFail, label = 'Copiar' }: { actions: CopyAction[]; onFail: () => void; label?: string }) {
  const [done, setDone] = useState('');
  useEffect(() => { if (!done) return; const timer = setTimeout(() => setDone(''), 2000); return () => clearTimeout(timer); }, [done]);
  async function run(action: CopyAction) {
    if (action.text === null) return;
    try { await navigator.clipboard.writeText(action.text); setDone(action.id); } catch { onFail(); }
  }
  return <fieldset className="log-actions"><legend className="sr-only">{label}</legend>
    {actions.map(({ id, label, Icon, text }) => <button key={id} type="button" className="ghost" aria-label={label} title={done === id ? 'Copiado' : label} disabled={text === null} onClick={() => { void run({ id, label, Icon, text }); }}>
      {done === id ? <Check size={14} aria-hidden={true} /> : <Icon size={14} aria-hidden={true} />}
    </button>)}
    <span className="sr-only" role="status">{done ? 'Copiado' : ''}</span>
  </fieldset>;
}
