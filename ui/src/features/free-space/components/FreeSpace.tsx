import { useState } from 'react';
import { HardDrive } from 'lucide-react';
import { bytesText } from '../../../../../src/shared/domain/values/size/bytes.mjs';
import { Disclosure } from '../../../shared/text/components/Disclosure';
import { GROUP_IDS, ITEMS } from '../constants/usage.constants.ts';
import { useProjectLabels } from '../hooks/use-project-labels';
import { useSpaceChoice } from '../hooks/use-space-choice';
import { useSpaceCleaning } from '../hooks/use-space-cleaning';
import { useSpaceUsage } from '../hooks/use-space-usage';
import { sum } from '../model/usage';
import { SpaceBlockers } from './SpaceBlockers';
import { SpaceConfirm } from './SpaceConfirm';
import { SpaceRow } from './SpaceRow';

/** What the Runner holds, item by item, and what to clear: each choice says what happens after it goes; nothing is removed before the person confirms. */
export function FreeSpace({ needsAttention = false, active = true, onOpenSessions }: { needsAttention?: boolean; active?: boolean; onOpenSessions?: () => void }) {
  const { usage, opened, measure } = useSpaceUsage(active);
  const { groups, kept } = usage;
  const labels = useProjectLabels(active && opened);
  const { chosen, choose, picked, total } = useSpaceChoice(groups);
  const { busy, message, failures, clean } = useSpaceCleaning(measure);
  const [confirming, setConfirming] = useState(false);
  const measuring = GROUP_IDS.some(id => groups[id] === undefined);
  const anyFreeable = ITEMS.some(item => sum(item, groups, 'freed') > 0);
  const label = total ? `Liberar ${bytesText(total)}` : 'Liberar espaço';
  return <Disclosure icon={HardDrive} summaryId="free-space-title" summary="Liberar espaço" openWhen={needsAttention} onOpen={measure}>
    <div className="free-space">
      <h3 className="free-space-title">O que o Runner ocupa{measuring && opened ? ' · calculando…' : ''}</h3>
      <SpaceBlockers usage={usage} labels={labels} onOpenSessions={onOpenSessions} />
      <ul className="free-space-groups" aria-label="O que o Runner ocupa">{ITEMS.map(item => <SpaceRow key={item.id} item={item} usage={groups} kept={kept} names={labels} chosen={chosen.has(item.id)} busy={busy} onChoose={choose} />)}</ul>
      {Object.values(groups).some(found => 'failure' in found) && <div role="alert" className="notice"><span>Não foi possível medir alguns grupos.</span><button type="button" onClick={measure}>Tentar de novo</button></div>}
      {!measuring && !anyFreeable && <p className="hint">{needsAttention ? 'O disco está quase cheio, mas os dados do Runner já estão limpos. Libere espaço em outros arquivos ou programas.' : 'Não há nada para liberar agora.'}</p>}
      {anyFreeable && <div className="actions"><button type="button" id="free-space-run" disabled={busy || !total} aria-busy={busy} onClick={() => setConfirming(true)}>{busy ? 'Liberando…' : label}</button></div>}
      {anyFreeable && !total && !busy && <p className="hint">Marque o que quer liberar.</p>}
      <p aria-live="polite" className="hint">{message}</p>
      {failures.length > 0 && <div role="alert"><ul className="free-space-failures">{failures.map(text => <li key={text}>{text}</li>)}</ul></div>}
    </div>
    <SpaceConfirm open={confirming} label={label} picked={picked} groups={groups} onCancel={() => setConfirming(false)}
      onConfirm={() => { setConfirming(false); void clean(picked.flatMap(item => item.groups)); }} />
  </Disclosure>;
}
