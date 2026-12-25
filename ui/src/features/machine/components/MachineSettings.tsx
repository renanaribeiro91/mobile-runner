import { useState, type ReactNode } from 'react';
import { Download, LoaderCircle, RefreshCw } from 'lucide-react';
import { messageFor } from '../../../shared/runner/runner-error';
import { CheckRow } from '../../../shared/components/check-row';
import { FreeSpace } from '../../free-space/components/FreeSpace';
import { InstallTool, LicenseDialog, targetFor, type InstallTarget, type Installer } from '../../requirements/components/install-tool';
import { reveal } from '../../../shared/model/reveal';
import { AccessSettings } from '../../settings/components/AccessSettings';
import { SigningTeam } from '../../settings/components/SigningTeam';
import type { Prerequisite } from '../model/machine.types';
import { missingTools, titleOf, type machineReport } from '../model/machine-report';
import type { MachineCheck } from '../hooks/use-machine-check';

const states: Record<string, { state: string; label: string }> = { ok: { state: 'ok', label: 'Pronto' }, warn: { state: 'warn', label: 'Atenção' } };

function PrerequisiteRow({ item, action }: { item: Prerequisite; action: ReactNode }) {
  const { state, label } = item.optional ? { state: 'pending', label: 'Opcional' } : states[item.status] ?? { state: 'blocked', label: 'Falta' };
  return <CheckRow state={state} label={label} title={titleOf(item)} action={action}>
    {item.what && <span>{item.what}</span>}
    {item.status !== 'ok' && <><span>{item.message}</span>{!action && item.action && item.action !== item.message && <span>{item.action}</span>}</>}
  </CheckRow>;
}

/** One click for whoever starts on a new computer: everything missing, in the right order. */
function InstallEverything({ targets, installer }: { targets: InstallTarget[]; installer: Installer }) {
  const [asking, setAsking] = useState(false);
  if (installer.queue) return <span role="status" className="hint"><LoaderCircle size={16} className="spin" aria-hidden="true" /> Instalando {installer.queue.done + 1} de {installer.queue.total}</span>;
  if (targets.length < 2) return null;
  return <><button type="button" className="primary" disabled={installer.blocked} onClick={() => targets.some(target => target.needsLicense) ? setAsking(true) : installer.startAll(targets)}><Download size={16} aria-hidden="true" />Instalar tudo que falta ({targets.length})</button>
    <LicenseDialog open={asking} onCancel={() => setAsking(false)} onAccept={() => { setAsking(false); installer.startAll(targets); }} /></>;
}

type Props = { title: ReactNode; machine: MachineCheck; report: ReturnType<typeof machineReport>; usedPlatforms: string[]; installer: Installer; active: boolean; onOpenSessions: () => void };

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
