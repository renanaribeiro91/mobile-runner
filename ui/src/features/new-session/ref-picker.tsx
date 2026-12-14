import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';

export type RefInfo = { name: string; subject: string; committedAt: string; unpushed?: boolean };
export type CommitInfo = { sha: string; subject: string; author: string; committedAt: string };
type Option = { value: string; label: string; detail?: string };
const namePattern = /^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,179}$/;
const lastCommitOf = (item: RefInfo) => `${item.subject} · ${since(item.committedAt)}`;

/** "há 2 h": how long ago a commit was made, in the unit people say it. */
export function since(iso: string, now = Date.now()) {
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60000));
  if (Number.isNaN(minutes)) return '';
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `há ${minutes} min`;
  if (minutes < 60 * 24) return `há ${Math.floor(minutes / 60)} h`;
  if (minutes < 60 * 24 * 30) return `há ${Math.floor(minutes / 60 / 24)} d`;
  return `em ${new Date(iso).toLocaleDateString('pt-BR')}`;
}

const shaPattern = /^[a-fA-F0-9]{7,64}$/;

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
  const [commit, setCommit] = useState<CommitInfo | null | undefined>(undefined);
  const list = useId();
  const root = useRef<HTMLDivElement>(null);
  const text = query.trim().toLowerCase();
  const matches = (item: RefInfo) => item.name.toLowerCase().includes(text);
  const groups: { title: string; options: Option[] }[] = [
    ...(local?.label.toLowerCase().includes(text) ? [{ title: 'Na pasta', options: [{ value: '', label: local.label }] }] : []),
    { title: 'Branches', options: branches.filter(matches).map(item => ({ value: item.name, label: item.name, detail: lastCommitOf(item) })) },
    { title: 'Tags', options: tags.filter(matches).map(item => ({ value: item.name, label: item.name, detail: lastCommitOf(item) })) },
  ];
  const lookingForCommit = shaPattern.test(text) && groups.every(group => group.options.length === 0);
  // A branch pushed after the last fetch is not listed yet; the plan fetches it and reports it if it does not exist.
  const typed = query.trim();
  if (!lookingForCommit && typed && namePattern.test(typed) && groups.every(group => group.options.length === 0)) groups.push({ title: 'Outra branch', options: [{ value: typed, label: `Usar a branch ${typed}` }] });
  if (commit) groups.push({ title: 'Commit', options: [{ value: commit.sha, label: commit.sha.slice(0, 7), detail: `${commit.subject} · ${commit.author}` }] });
  const flat = groups.flatMap(group => group.options);

// biome-ignore lint/correctness/useExhaustiveDependencies: findCommit muda a cada render; a busca só segue o texto digitado.
  useEffect(() => {
    setCommit(undefined);
    if (!lookingForCommit) return;
    let live = true;
    const timer = setTimeout(() => { findCommit(text).then(found => { if (live) setCommit(found); }, () => { if (live) setCommit(null); }); }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [lookingForCommit, text]);
// biome-ignore lint/correctness/useExhaustiveDependencies: text e commit são gatilhos: a seleção volta ao primeiro item.
  useEffect(() => { setActive(0); }, [text, commit]);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => { if (!root.current?.contains(event.target as Node)) { setOpen(false); setQuery(''); } };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  function choose(option: Option | undefined) {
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
