import { useState } from 'react';
import { Download, LoaderCircle } from 'lucide-react';
import { ConfirmDialog } from '../../../../shared/choice/components/ConfirmDialog';
import { AndroidTerms } from '../../../requirements/tools/components/AndroidTerms';
import { XcodeTerms } from '../../../requirements/tools/components/XcodeTerms';
import type { InstallTarget, Installer } from '../../../requirements/tools/types/install-tool.types';
import { chosenOf, neededBy, nameOf } from '../model/install-choice';

/** For whoever starts on a new computer: what is missing, in the right order, with the person choosing what goes in. */
export function InstallEverything({ targets: missing, installer }: { targets: InstallTarget[]; installer: Installer }) {
  const [asking, setAsking] = useState(false);
  const [marks, setMarks] = useState<Record<string, boolean>>({});
  if (installer.queue) return <span role="status" className="hint"><LoaderCircle size={16} className="spin" aria-hidden="true" /> Instalando {installer.queue.done + 1} de {installer.queue.total}</span>;
  // What is already on its way is not asked for again.
  const targets = missing.filter(target => !['started', 'cancelling', 'installed', 'waiting'].includes(installer.state(target)?.status ?? ''));
  if (targets.length < 2) return null;
  const chosen = chosenOf(targets, marks), terms = new Set(chosen.map(target => target.needsLicense));
  return <><button type="button" className="primary" onClick={() => { setMarks({}); setAsking(true); }}><Download size={16} aria-hidden="true" />Instalar o que falta ({targets.length})</button>
    <ConfirmDialog open={asking} title="O que instalar?" confirmTone="primary" confirmLabel={terms.has('android') || terms.has('xcode') ? 'Aceitar e instalar' : 'Instalar'} confirmDisabled={!chosen.length}
      onCancel={() => setAsking(false)} onConfirm={() => { setAsking(false); installer.startAll(chosen); }}>
      <ul className="install-choice" aria-label="O que instalar">{targets.map(target => {
        const needed = neededBy(target, chosen);
        return <li key={target.id}><label className="check-line"><input type="checkbox" checked={chosen.includes(target)} disabled={needed} onChange={event => setMarks({ ...marks, [target.id]: event.target.checked })} />{nameOf(target)}
          {(needed || target.optional) && <span className="hint">{needed ? 'Necessário para o Android' : 'Opcional'}</span>}</label></li>;
      })}</ul>
      {terms.has('xcode') && <XcodeTerms />}
      {terms.has('android') && <AndroidTerms />}
    </ConfirmDialog></>;
}
