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
export function MachineSettings({ title, machine: { prerequisites, checking, failure, check }, report, usedPlatforms, installer, active, onOpenSessions }: Props) {
  function actionOf(item: Prerequisite) {
    if (item.status === 'ok') return null;
    const id = item.id.toLowerCase();
    if (id === 'registry') return <button type="button" onClick={() => reveal('registry-title', 'registry-token')}>Informar token</button>;
    if (id === 'corporate-ca') return <button type="button" onClick={() => { void check(); }}>Verificar de novo</button>;
    if (id === 'disk') return <button type="button" onClick={() => reveal('free-space-title', 'free-space-run')}>Liberar espaço</button>;
    if (item.code === 'JAVA_SLOW') return <button type="button" onClick={() => { void check(); }}>Verificar de novo</button>;
    const tool = targetFor(item.prerequisite?.installId, item.version, prerequisites.some(entry => entry.id.toLowerCase() === 'jdk' && entry.status !== 'ok' && !['JAVA_SLOW', 'JAVA_PROJECT_VERSION'].includes(entry.code ?? '')));
    if (tool) return <InstallTool target={tool} installer={installer} help={item.prerequisite?.url} />;
    return item.prerequisite?.url ? <a className="button" href={item.prerequisite.url} target="_blank" rel="noreferrer">{id === 'firewall' || id === 'project-network' ? 'Ver instruções' : 'Ver como instalar'}</a> : null;
  }
  return <>
    {title}
    <p className="page-description">Ferramentas, download das dependências e espaço em disco deste computador.</p>
    <section aria-label="Ajustes">
      <div className="section-head"><p className="hint" aria-live="polite">{report.total > 0 ? `${report.ready} de ${report.total} prontos` : checking ? 'Verificando…' : ''}</p>
        <span className="inline"><InstallEverything targets={missingTools(report, usedPlatforms)} installer={installer} />
        <button type="button" onClick={() => { void check(); }} disabled={checking} aria-busy={checking}>
          {checking ? <LoaderCircle size={16} className="spin" aria-hidden="true" /> : <RefreshCw size={16} aria-hidden="true" />}{checking ? 'Verificando…' : 'Verificar de novo'}</button></span></div>
      {report.groups.map(group => <div className="check-group" key={group.id}>
        <h2>{group.title}</h2>
        <ul className="checks">{group.items.map(item => <PrerequisiteRow key={item.id} item={item} action={actionOf(item)} />)}</ul></div>)}
      {failure === 'CORE_TIMEOUT' ? <p role="status" className="notice" data-tone="warn">{messageFor(failure)}</p> : failure && <p role="alert">{messageFor(failure)}</p>}
      <div className="disclosure-group">
        <AccessSettings prerequisites={prerequisites} onChanged={() => { void check(); }} />
        <SigningTeam />
        <FreeSpace needsAttention={prerequisites.some(item => item.id === 'disk' && item.status !== 'ok')} active={active} onOpenSessions={onOpenSessions} />
      </div>
    </section>
  </>;
}
