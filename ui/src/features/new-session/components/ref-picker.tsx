import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { CommitInfo, RefInfo } from '../model/git-refs.types';
import { useRefSearch } from '../hooks/use-ref-search';
import type { RefOption } from '../model/use-ref-search.types';

/** The one "Versão" field: a searchable list of branches and tags; a pasted SHA shows its commit as the result. */
export function RefPicker({ id, branches, tags, value, onChange, findCommit, local, display, label = 'Buscar branch, tag ou SHA', placeholder = 'Buscar branch, tag ou SHA' }: {
  id: string; branches: RefInfo[]; tags: RefInfo[]; value: string; onChange(ref: string): void;
  findCommit(sha: string): Promise<CommitInfo | null>;
  /** A first group "Na pasta" whose one option is the folder as it is (value ''); `display` is what the closed field shows. */
  local?: { label: string }; display?: string; label?: string; placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const list = useId();
  const root = useRef<HTMLDivElement>(null);
  const { groups, flat, text, commit, lookingForCommit } = useRefSearch({ query, branches, tags, findCommit, local });
// biome-ignore lint/correctness/useExhaustiveDependencies: text e commit são gatilhos: a seleção volta ao primeiro item.
  useEffect(() => { setActive(0); }, [text, commit]);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => { if (!root.current?.contains(event.target as Node)) { setOpen(false); setQuery(''); } };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  function choose(option: RefOption | undefined) {
    if (!option) return;
    onChange(option.value); setOpen(false); setQuery('');
  }
  function onKey(event: React.KeyboardEvent) {
    if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true); setActive(index => Math.min(index + 1, flat.length - 1)); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(index => Math.max(index - 1, 0)); }
    else if (event.key === 'Enter' && open) { event.preventDefault(); choose(flat[active]); }
    else if (event.key === 'Escape' && open) { event.preventDefault(); setOpen(false); setQuery(''); }
  }

  let position = -1;
  return <div className="ref-picker" ref={root}>
    <div className="ref-picker-input">
      <input id={id} role="combobox" aria-expanded={open} aria-controls={list} aria-autocomplete="list" autoComplete="off" spellCheck={false}
        aria-label={display ? label : undefined} placeholder={placeholder} title={open ? undefined : display} maxLength={64} value={open ? query : display ?? value}
        onFocus={() => setOpen(true)} onBlur={() => { setOpen(false); setQuery(''); }} onChange={event => { setOpen(true); setQuery(event.target.value); }} onKeyDown={onKey}
        aria-activedescendant={open && flat[active] ? `${list}-${active}` : undefined} />
      <ChevronDown size={16} aria-hidden="true" />
    </div>
    {open && <div className="ref-picker-list" id={list} role="listbox" aria-label="Versões" onMouseDown={event => event.preventDefault()}>
      {groups.map(group => group.options.length > 0 && <div key={group.title}>
        <p className="ref-picker-group" aria-hidden="true">{group.title}</p>
        {group.options.map(option => {
          position += 1;
          const index = position;
          return <div key={option.value} id={`${list}-${index}`} role="option" tabIndex={-1} aria-selected={option.value === value} data-active={index === active}
            onMouseDown={event => { event.preventDefault(); choose(option); }} onMouseMove={() => setActive(index)}>
            <span>{option.label}</span>{option.detail && <small>{option.detail}</small>}</div>;
        })}
      </div>)}
      {flat.length === 0 && <p className="ref-picker-empty">{lookingForCommit ? (commit === null ? 'Nenhum commit com esse código' : 'Procurando…') : 'Nada encontrado'}</p>}
    </div>}
  </div>;
}
