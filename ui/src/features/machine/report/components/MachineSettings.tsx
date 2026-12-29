import { useState } from 'react';
import { LoaderCircle, RefreshCw } from 'lucide-react';
import { messageFor } from '../../../../shared/runner/model/runner-error';
import { FreeSpace } from '../../../free-space/components/FreeSpace';
import { InstallTool } from '../../../requirements/tools/components/InstallTool';
import { targetFor } from '../../../requirements/tools/model/install-target';
import { reveal } from '../../../../shared/window/model/reveal';
import { AccessSettings } from '../../../settings/access/components/AccessSettings';
import { SigningTeam } from '../../../settings/signing/components/SigningTeam';
import type { Prerequisite } from '../types/machine.types';
import { missingTools } from '../model/machine-report';
import type { Props } from '../types/machine-settings.types';
import { PrerequisiteRow } from './PrerequisiteRow';
import { InstallEverything } from './InstallEverything';

/** Ajustes: the tools of this computer, access to the dependencies, signing and disk space. */
export function MachineSettings({ title, machine: { prerequisites, checking, failure, check, updates, look }, report, usedPlatforms, installer, active, onOpenSessions }: Props) {
  // The Runner looks at the computer on its own too, and that changes nothing on screen until it has the answer: only a check the person asked for, or the very first, says it is running.
  const [asked, setAsked] = useState(false);
  const busy = asked || (checking && report.total === 0);
  const checkNow = () => { setAsked(true); void look(true); void check().finally(() => setAsked(false)); };
  // What is missing or broken comes first: a new version is offered only for what is ready.
  const updateOf = (item: Prerequisite) => item.status === 'ok' ? updates.find(update => update.id === item.id.toLowerCase()) : undefined;
  function actionOf(item: Prerequisite) {
    if (item.status === 'ok') {
      const newer = targetFor(updateOf(item)?.installId);
      return newer && <InstallTool target={newer} installer={installer} help={item.prerequisite?.url} />;
    }
    const id = item.id.toLowerCase();
    if (id === 'registry') return <button type="button" onClick={() => reveal('registry-title', 'registry-token')}>Informar token</button>;
    if (id === 'corporate-ca') return <button type="button" onClick={checkNow} disabled={asked}>Verificar de novo</button>;
    if (id === 'disk') return <button type="button" onClick={() => reveal('free-space-title', 'free-space-run')}>Liberar espaço</button>;
    if (item.code === 'JAVA_SLOW') return <button type="button" onClick={checkNow} disabled={asked}>Verificar de novo</button>;
    const tool = targetFor(item.prerequisite?.installId, item.version, prerequisites.some(entry => entry.id.toLowerCase() === 'jdk' && entry.status !== 'ok' && !['JAVA_SLOW', 'JAVA_PROJECT_VERSION'].includes(entry.code ?? '')));
    if (tool) return <InstallTool target={tool} installer={installer} help={item.prerequisite?.url} />;
    return item.prerequisite?.url ? <a className="button" href={item.prerequisite.url} target="_blank" rel="noreferrer">{id === 'firewall' || id === 'project-network' ? 'Ver instruções' : 'Ver como instalar'}</a> : null;
  }
  return <>
    {title}
    <p className="page-description">Ferramentas, download das dependências e espaço em disco deste computador.</p>
    <section aria-label="Ajustes">
      <div className="section-head"><p className="hint" aria-live="polite">{report.total > 0 ? `${report.ready} de ${report.total} prontos` : busy ? 'Verificando…' : ''}</p>
        <span className="inline"><InstallEverything targets={missingTools(report, usedPlatforms)} installer={installer} />
        <button type="button" onClick={checkNow} disabled={busy} aria-busy={busy}>
          {busy ? <LoaderCircle size={16} className="spin" aria-hidden="true" /> : <RefreshCw size={16} aria-hidden="true" />}{busy ? 'Verificando…' : 'Verificar de novo'}</button></span></div>
      {report.groups.map(group => <div className="check-group" key={group.id}>
        <h2>{group.title}</h2>
        <ul className="checks">{group.items.map(item => <PrerequisiteRow key={item.id} item={item} action={actionOf(item)} update={updateOf(item)} />)}</ul></div>)}
      {failure === 'CORE_TIMEOUT' ? <p role="status" className="notice" data-tone="warn">{messageFor(failure)}</p> : failure && <p role="alert">{messageFor(failure)}</p>}
      <div className="disclosure-group">
        <AccessSettings prerequisites={prerequisites} onChanged={() => { void check(); }} />
        <SigningTeam />
        <FreeSpace needsAttention={prerequisites.some(item => item.id === 'disk' && item.status !== 'ok')} active={active} onOpenSessions={onOpenSessions} />
      </div>
    </section>
  </>;
}
