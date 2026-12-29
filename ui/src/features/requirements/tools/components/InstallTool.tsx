import { useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import type { InstallTarget, Installer } from '../types/install-tool.types';
import { STORE_WAIT, steps, WAIT } from '../constants/install-steps.constants';
import { progressOf } from '../model/install-progress';
import { LicenseDialog } from './LicenseDialog';

/** `help`: the official page of the tool, offered when the Runner could not install it. */
export function InstallTool({ target, installer, help }: { target: InstallTarget; installer: Installer; help?: string | null }) {
  const [asking, setAsking] = useState(false);
  const state = installer.state(target), status = state?.status ?? '';
  const running = status === 'started' || status === 'cancelling';
  const doing = status === 'cancelling' ? 'Cancelando…' : status === 'installed' ? 'Conferindo…' : status === 'queued' ? steps.queued
    : `${state?.stage ? `${state.stage}: ` : ''}${steps[state?.step ?? ''] ?? 'Instalando…'}${progressOf(state)}`;
  return <span className="install-tool">
    <span className="inline">
      {running || status === 'installed' || status === 'queued'
        ? <><span className="inline" role="status"><LoaderCircle size={16} className="spin" aria-hidden="true" /> {doing}</span>
          {/* What the App Store is bringing is stopped there. */}
          {running && state?.step !== 'store' && <button type="button" className="danger" onClick={() => installer.cancel(target)} disabled={status === 'cancelling'}>Cancelar</button>}</>
        : status !== 'waiting' && <button type="button" onClick={() => target.needsLicense ? setAsking(true) : installer.start(target)}>{target.label}</button>}
    </span>
    {status === 'waiting' && <span role="status">{STORE_WAIT[target.id] ?? WAIT}</span>}
    {status === 'failed' && <><span role="alert">{state?.message}</span>{help && <a href={help} target="_blank" rel="noreferrer">Ver como instalar</a>}</>}
    {status === 'cancelled' && <span className="hint" role="status">Instalação cancelada.</span>}
    {target.needsLicense && <LicenseDialog terms={target.needsLicense} open={asking} onCancel={() => setAsking(false)} onAccept={() => { setAsking(false); installer.start(target); }} />}
  </span>;
}
