import { useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useBusy } from '../busy';
import { Skeleton } from '../skeleton';
import { Switch } from '../switch';
import type { KnownNotice, KnownPath } from './known-screens.types';
import { useKnownScreens } from './use-known-screens';

type Change = (op: string, args: object) => Promise<boolean>;

const stepsOf = ({ steps, from }: KnownPath) => `${steps.length} ${steps.length === 1 ? 'passo' : 'passos'}${from ? `, a partir de “${from}”` : ''}`;

function PathRow({ path, change }: { path: KnownPath; change: Change }) {
  return <li className="known-row"><span className="known-name"><strong>{path.name}</strong><span className="hint">{stepsOf(path)}</span></span>
    {path.changed && <span className="badge" data-tone="warn">O app mudou</span>}
    <button type="button" className="ghost icon-only" aria-label={`Apagar o caminho ${path.name}`} onClick={() => { void change('path_remove', { name: path.name }); }}><Trash2 size={16} aria-hidden="true" /></button></li>;
}

function NoticeRow({ notice, change }: { notice: KnownNotice; change: Change }) {
  return <li className="known-row"><span className="known-name"><strong>{notice.see}</strong><span className="hint">Fecha em “{notice.tap}”</span></span>
    <label className="known-switch"><span>Fechar sozinho</span><Switch checked={notice.on} aria-label={`Fechar sozinho: ${notice.see}`} onChange={event => { void change(event.target.checked ? 'notice_on' : 'notice_off', { id: notice.id }); }} /></label>
    <button type="button" className="ghost icon-only" aria-label={`Apagar o aviso ${notice.see}`} onClick={() => { void change('notice_remove', { id: notice.id }); }}><Trash2 size={16} aria-hidden="true" /></button></li>;
}

function AddNotice({ change }: { change: Change }) {
  const [see, setSee] = useState(''), [tap, setTap] = useState('');
  const { busy, run } = useBusy();
  const ready = see.trim().length > 1 && tap.trim().length > 1;
  const add = async (event: FormEvent) => { event.preventDefault(); await run(async () => { if (await change('notice_add', { see: see.trim(), tap: tap.trim() })) { setSee(''); setTap(''); } }); };
  return <form className="known-add" onSubmit={event => { void add(event); }}>
    <div className="field"><label htmlFor="notice-see">Texto do aviso</label><input id="notice-see" value={see} maxLength={120} placeholder="Novidades da versão" onChange={event => setSee(event.target.value)} /></div>
    <div className="field"><label htmlFor="notice-tap">Botão que fecha</label><input id="notice-tap" value={tap} maxLength={120} placeholder="Agora não" onChange={event => setTap(event.target.value)} /></div>
    <button type="submit" disabled={busy || !ready}><Plus size={16} aria-hidden="true" />Adicionar aviso</button></form>;
}

/** What the agent already knows of this app's screens: the paths it repeats and the notices it may close on the way. */
export function KnownScreens({ repositoryId, onHowTo }: { repositoryId: string; onHowTo: () => void }) {
  const { known, failure, reload, change } = useKnownScreens(repositoryId);
  if (!known) return failure ? <div className="notice" data-tone="warn" role="alert">{failure}<button type="button" onClick={reload}>Tentar de novo</button></div> : <Skeleton label="Lendo as telas conhecidas…" />;
  return <div className="known-screens">
    {failure && <p role="alert">{failure}</p>}
    <section className="block" aria-labelledby="known-paths"><h3 id="known-paths">Caminhos salvos</h3>
      <p className="hint">O agente usa estes caminhos para chegar direto a uma tela. Peça a ele: “salva este caminho como Meus favoritos”. <button type="button" className="link" onClick={onHowTo}>Como funciona</button></p>
      {known.paths.length ? <ul className="known-list">{known.paths.map(path => <PathRow key={path.name} path={path} change={change} />)}</ul> : <p>Nenhum caminho salvo.</p>}
    </section>
    <section className="block" aria-labelledby="known-notices"><h3 id="known-notices">Avisos do app</h3>
      <p className="hint">Avisos que aparecem no meio do uso, como novidades da versão. Com “Fechar sozinho” ligado, o Runner fecha o aviso quando é o agente que está usando o app. Avisos que gravam, apagam, compram ou aceitam algo não entram aqui.</p>
      {known.notices.length ? <ul className="known-list">{known.notices.map(notice => <NoticeRow key={notice.id} notice={notice} change={change} />)}</ul> : <p>Nenhum aviso cadastrado.</p>}
      <AddNotice change={change} />
    </section>
  </div>;
}
