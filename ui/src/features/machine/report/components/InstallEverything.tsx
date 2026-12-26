import { useState } from 'react';
import { Download, LoaderCircle } from 'lucide-react';
import { LicenseDialog } from '../../../requirements/tools/components/LicenseDialog';
import type { InstallTarget, Installer } from '../../../requirements/tools/types/install-tool.types';

/** One click for whoever starts on a new computer: everything missing, in the right order. */
export function InstallEverything({ targets, installer }: { targets: InstallTarget[]; installer: Installer }) {
  const [asking, setAsking] = useState(false);
  if (installer.queue) return <span role="status" className="hint"><LoaderCircle size={16} className="spin" aria-hidden="true" /> Instalando {installer.queue.done + 1} de {installer.queue.total}</span>;
  if (targets.length < 2) return null;
  return <><button type="button" className="primary" disabled={installer.blocked} onClick={() => targets.some(target => target.needsLicense) ? setAsking(true) : installer.startAll(targets)}><Download size={16} aria-hidden="true" />Instalar tudo que falta ({targets.length})</button>
    <LicenseDialog open={asking} onCancel={() => setAsking(false)} onAccept={() => { setAsking(false); installer.startAll(targets); }} /></>;
}
