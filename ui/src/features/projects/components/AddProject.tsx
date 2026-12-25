import { invoke } from '../../../shared/runner/runner';
import { FolderOpen } from 'lucide-react';
import { useState } from 'react';
import { BusyText, useBusy } from '../../../shared/components/busy';
import { Hint } from '../../../shared/components/hint';
import { platformLabels, platformsForHost } from '../../../shared/model/platform-labels';
import { errorOf, messageFor } from '../../../shared/runner/runner-error';

type FoundApp = { name: string; kind: string; projectRoot: string; capabilities: Record<string, string> };
type Found = { apps: FoundApp[]; issues: { code: string }[] };
type Pending = { folder: string; found: Found };

const runsOn = (app: FoundApp) => platformsForHost(Object.entries(app.capabilities).filter(([, status]) => status === 'STRUCTURE_VERIFIED').map(([name]) => name)).map(name => platformLabels[name] ?? name);

const noCommitFolder = 'Escolha a pasta raiz de um projeto Git (a que tem a pasta .git) com ao menos um commit.';
// The version-list message of this code is about refreshing refs, which a folder with no commit never reaches.
const failureOf = (error: unknown) => { const { code, reason } = errorOf(error); return reason ?? (code === 'GIT_REFERENCE_UNAVAILABLE' ? noCommitFolder : messageFor(code)); };

/** Registers a project: the native folder picker, then straight to the project; a choice only when the folder holds several apps. */
export function AddProject({ label = 'Adicionar projeto', replaces, compact = false, onAdded }: { label?: string; replaces?: string; compact?: boolean; onAdded: (id: string) => void }) {
  const { busy, run } = useBusy();
  const [pending, setPending] = useState<Pending | null>(null);
  const [app, setApp] = useState('');
  const [failure, setFailure] = useState('');

  async function register(path: string, chosen?: string) {
    setFailure('');
    try {
      const found = await invoke('projects.inspect', { path, ref: 'HEAD' }) as Found;
      if (found.apps.length > 1 && !chosen) { setPending({ folder: path, found }); setApp(''); return; }
      const added = await invoke('catalog.add', { path, ...(chosen ? { app: chosen } : {}) }) as { id: string };
      if (replaces) await invoke('catalog.remove', { id: replaces });
      setPending(null); onAdded(added.id);
    } catch (error) { setPending(null); setFailure(failureOf(error)); }
  }
  async function choose() {
    try {
      const picked = await invoke('files.pick', { kind: 'directory' }) as { paths: string[] };
      if (picked.paths[0]) await register(picked.paths[0]);
    } catch (error) { setFailure(failureOf(error)); }
  }
  const start = () => { void run(choose); };

  return <div className="add-project">
    <button type="button" className={compact ? undefined : 'primary'} onClick={start} disabled={busy} aria-busy={busy}><BusyText busy={busy} idle={label} working="Analisando…" /></button>
    {failure && <div role="alert" className="notice"><span>{failure}</span><button type="button" onClick={start} disabled={busy}><FolderOpen size={16} aria-hidden="true" />Escolher outra pasta</button></div>}
    {pending && <fieldset className="app-choice" aria-label="Apps encontrados">
      <legend>Qual app?<Hint text="O Runner só leu a pasta: nada foi executado nem alterado." label="apps encontrados" /></legend>
      {pending.found.apps.map(item => <label key={`${item.projectRoot}/${item.name}`} className="app-option" data-checked={app === item.name}>
        <input type="radio" name="project-app" checked={app === item.name} onChange={() => setApp(item.name)} />
        <span className="row-main"><strong>{item.name}</strong><span>{runsOn(item).length ? `Roda em ${runsOn(item).join(', ')}` : 'As plataformas ainda não foram analisadas'}</span></span>
      </label>)}
      {pending.found.issues.length > 0 && <ul className="notes">{[...new Set(pending.found.issues.map(issue => messageFor(issue.code)))].map(text => <li key={text}>{text}</li>)}</ul>}
      <div className="actions"><button type="button" className="primary" disabled={!app || busy} onClick={() => { void run(() => register(pending.folder, app)); }}>Adicionar</button>
        <button type="button" onClick={() => setPending(null)}>Cancelar</button></div>
    </fieldset>}
  </div>;
}
