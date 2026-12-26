import { HardDrive } from 'lucide-react';
import { bytesText } from '../../../../../src/shared/domain/values/size/bytes.mjs';
import { ConfirmDialog } from '../../../shared/choice/components/confirm';
import { Disclosure } from '../../../shared/text/components/disclosure';
import { SpaceRow } from './SpaceRow';
import { blockedText, sized, sum } from '../model/usage';
import { ITEMS } from '../constants/usage.constants.ts';
import { useFreeSpace } from '../hooks/use-free-space';
import { STAYS } from '../constants/free-space.constants.ts';

/** What the Runner holds, item by item, and what to clear: each choice says what happens after it goes; nothing is removed before the person confirms. */
export function FreeSpace({ needsAttention = false, active = true, onOpenSessions }: { needsAttention?: boolean; active?: boolean; onOpenSessions?: () => void }) {
  const { opened, open, measureAgain, usage, chosen, choose, confirming, setConfirming, busy, message, failures, holders, names, kept, installing, picked, total, measuring, anyFreeable, label, prune } = useFreeSpace(active);
  const failed = Object.values(usage).some(measure => 'failure' in measure);
  const waiting = ITEMS.filter(item => sum(item, usage, 'freed') === 0 && item.groups.some(group => sized(usage[group])?.blocked === 'live-session') && sum(item, usage, 'bytes') > 0);
  return <Disclosure icon={HardDrive} summaryId="free-space-title" summary="Liberar espaço" openWhen={needsAttention} onOpen={open}>
    <div className="free-space">
      <h3 className="free-space-title">O que o Runner ocupa{measuring > 0 && opened ? ' · calculando…' : ''}</h3>
      {waiting.length > 0 && <div className="notice" data-tone="warn" role="status" data-testid="free-space-blockers"><span>{blockedText(holders, names, installing)} {new Intl.ListFormat('pt-BR').format(waiting.map(item => item.name))} {waiting.length === 1 ? 'fica disponível' : 'ficam disponíveis'} quando {holders.length === 1 ? 'ela parar' : 'elas pararem'}.</span>
        {onOpenSessions && <button type="button" onClick={onOpenSessions}>Ver sessões</button>}</div>}
      <ul className="free-space-groups" aria-label="O que o Runner ocupa">{ITEMS.map(item => <SpaceRow key={item.id} item={item} usage={usage} kept={kept} names={names} chosen={chosen.has(item.id)} busy={busy} onChoose={choose} />)}</ul>
      {failed && <div role="alert" className="notice"><span>Não foi possível medir alguns grupos.</span><button type="button" onClick={measureAgain}>Tentar de novo</button></div>}
      {measuring === 0 && !anyFreeable && <p className="hint">{needsAttention ? 'O disco está quase cheio, mas os dados do Runner já estão limpos. Libere espaço em outros arquivos ou programas.' : 'Não há nada para liberar agora.'}</p>}
      {anyFreeable && <div className="actions"><button type="button" id="free-space-run" disabled={busy || !total} aria-busy={busy} onClick={() => setConfirming(true)}>{busy ? 'Liberando…' : label}</button></div>}
      {anyFreeable && !total && !busy && <p className="hint">Marque o que quer liberar.</p>}
      <p aria-live="polite" className="hint">{message}</p>
      {failures.length > 0 && <div role="alert"><ul className="free-space-failures">{failures.map(text => <li key={text}>{text}</li>)}</ul></div>}
    </div>
    <ConfirmDialog open={confirming} title={`${label}?`} confirmLabel={label} onConfirm={() => { void prune(); }} onCancel={() => setConfirming(false)}>
      <div className="free-space-confirm">
        <ul className="free-space-groups" aria-label="O que será apagado">{picked.map(item => <li key={item.id}><span className="free-space-name">{item.name}</span><strong>{bytesText(sum(item, usage, 'freed'))}</strong><small className="hint">{item.effect}</small></li>)}</ul>
        <p className="hint">{STAYS}</p>
        <p>Não dá para desfazer.</p>
      </div>
    </ConfirmDialog>
  </Disclosure>;
}
