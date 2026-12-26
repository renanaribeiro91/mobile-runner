import { useState } from 'react';
import { PlanAction } from '../../../requirements/plan/components/plan-action';
import { findCommit } from '../../version/model/git-refs';
import { folderText, runningFact, runsIn, sameRef } from '../model/linked-version';
import { RefPicker } from '../../version/components/ref-picker';
import type { LinkRow } from '../../choice/types/session-choice.types';
import type { LinkedProjects } from '../hooks/use-linked-projects';
import { SHOWN } from '../constants/linked-project-rows.constants.ts';

function LinkedProjectRow({ row, linked, onReread }: { row: LinkRow; linked: LinkedProjects; onReread: () => void }) {
  const picked = linked.providerOf(row);
  const onCode = linked.isLinked(picked.repositoryId);
  const ref = linked.versionOf(picked.repositoryId);
  const running = runsIn(picked, ref);
  const id = `link-${row.name.replace(/[^a-z0-9]+/gi, '-')}`;
  const providerRef = linked.refs[picked.repositoryId];
  const mismatch = linked.mismatch(row);
  return <div className="link-row">
    <span className="link-name"><span id={id}>{picked.label}</span>
      {(running || onCode) && <span className="link-status">{running ? 'em execução' : 'inicia com a sessão'}</span>}</span>
    <select className="link-choice" aria-label={`De onde vem ${picked.label}`} value={onCode ? 'local' : 'published'}
      onChange={event => linked.setOnCode(row, event.target.value === 'local')}>
      <option value="local">Seu código</option><option value="published">Endereço publicado</option></select>
    {row.providers.length > 1 && <select className="link-source" aria-label={`Projeto que oferece ${picked.label}`} value={picked.repositoryId} onChange={event => linked.pickProvider(row, event.target.value)}>{row.providers.map(item => <option key={item.repositoryId} value={item.repositoryId}>de {item.name}</option>)}</select>}
    {onCode && <span className="link-version"><RefPicker id={`${id}-version`} key={picked.repositoryId} branches={providerRef?.branches ?? []} tags={providerRef?.tags ?? []} value={ref} display={ref || folderText(picked)}
      label={`Versão de ${picked.label}`} placeholder="Buscar versão" local={{ label: picked.current.branch ? `${picked.current.branch} · local` : 'Pasta local' }} onChange={next => linked.pickVersion(picked.repositoryId, next)}
      findCommit={sha => findCommit(picked.repositoryId, sha)} /></span>}
    {mismatch && <p className="link-fact" role="alert" data-testid="link-mismatch">{mismatch} Escolha outra versão ou use o endereço publicado.</p>}
    {picked.running.length > 0 && <div className="hint link-fact" data-testid="link-fact">
      {onCode && running && <>Rodando: {runningFact(picked.running.find(item => sameRef(item, ref))!)}. Vai usar a que já está rodando.</>}
      {onCode && !running && <>Rodando em outra versão: {picked.running.map(runningFact).join('; ')}. Ela continua rodando.</>}
      {!onCode && <><span>Continua rodando: {picked.running.map(runningFact).join('; ')}. Não afeta este app, que usa o endereço dele.</span>
        {picked.running.map(item => <PlanAction key={item.id} action={{ kind: 'stop-session', sessionId: item.id, label: 'Parar', project: picked.label, users: item.users ?? [] }} onDone={onReread} />)}</>}
    </div>}
  </div>;
}

/** Where each address the project requires comes from: the published one, or another project of the person, in the version chosen. */
export function LinkedProjectRows({ linked, onReread }: { linked: LinkedProjects; onReread: () => void }) {
  const [all, setAll] = useState(false);
  return <fieldset className="link-rows" aria-label="Projetos ligados"><legend>Projetos ligados</legend>
    {(all ? linked.rows : linked.rows.slice(0, SHOWN)).map(row => <LinkedProjectRow key={row.name} row={row} linked={linked} onReread={onReread} />)}
    {linked.rows.length > SHOWN && !all && <button type="button" className="link" onClick={() => setAll(true)}>Ver todos ({linked.rows.length})</button>}
  </fieldset>;
}
