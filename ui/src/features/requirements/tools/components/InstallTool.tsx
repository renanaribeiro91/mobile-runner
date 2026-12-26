import { useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import type { InstallTarget, Installer } from '../types/install-tool.types';
import { steps } from '../constants/install-steps.constants';
import { progressOf } from '../model/install-progress';
import { LicenseDialog } from './LicenseDialog';

/** `help`: the official page of the tool, offered when the Runner could not install it. */
export function InstallTool({ target, installer, help }: { target: InstallTarget; installer: Installer; help?: string | null }) {
  const [asking, setAsking] = useState(false);
  const state = installer.state(target);
  const running = state?.status === 'started' || state?.status === 'cancelling';
  return <span className="install-tool">
    <span className="inline">
      {running
        ? <><span role="status"><LoaderCircle size={16} className="spin" aria-hidden="true" /> {state?.status === 'cancelling' ? 'Cancelando…' : `${state?.stage ? `${state.stage}: ` : ''}${steps[state?.step ?? ''] ?? 'Instalando…'}${progressOf(state)}`}</span>
          <button type="button" className="danger" onClick={() => installer.cancel(target)} disabled={state?.status === 'cancelling'}>Cancelar</button></>
        : state?.status !== 'waiting' && <button type="button" disabled={installer.blocked} onClick={() => target.needsLicense ? setAsking(true) : installer.start(target)}>{installer.blocked && !installer.queue ? 'Verificando…' : target.label}</button>}
    </span>
    {state?.status === 'waiting' && <span role="status">Conclua na janela que abriu; o Runner confere quando você voltar.</span>}
    {state?.status === 'failed' && <><span role="alert">{state.message}</span>{help && <a href={help} target="_blank" rel="noreferrer">Ver como instalar</a>}</>}
    {state?.status === 'cancelled' && <span className="hint" role="status">Instalação cancelada.</span>}
    {target.needsLicense && <LicenseDialog open={asking} onCancel={() => setAsking(false)} onAccept={() => { setAsking(false); installer.start(target); }} />}
  </span>;
}
