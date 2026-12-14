import { HardDrive } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ConfirmDialog } from './confirm';
import { Disclosure } from './disclosure';
import { errorOf, messageFor } from '../runner-error';
import { hostIsMac } from './platform-labels';

type Entry = { bytes: number; freed: number; blocked?: string };
type Measure = Entry | { failure: string };
type Holder = { id: string; repositoryId?: string; uncertain: boolean };
type Kept = { group: string; repositoryId: string; reason: 'LIVE' | 'UNSAVED' };
type Result = { bytesFreed: number; installing?: boolean; kept?: Kept[]; groups: Record<string, Entry>; failed: { group: string; name: string; code: string }[]; blockedBy?: Holder[] };
type Item = { id: string; name: string; what: string; effect: string; groups: string[] };

/** What the person sees, not the folders: each item adds up the core groups it gathers. Copies of stopped sessions, old apps, update leftovers and folders nobody owns are cleaned by the Runner itself. */
const ALL_ITEMS: Item[] = [
  { id: 'dependencies', name: 'Dependências dos projetos', what: 'Pacotes que os projetos baixaram (npm e Git).', effect: 'A próxima execução de cada projeto baixa tudo de novo e demora mais.', groups: ['dependencies', 'installerCaches', 'gitCache'] },
  { id: 'node', name: 'Versões do Node', what: 'Node baixado para rodar os projetos.', effect: 'Baixado de novo na próxima execução que pedir essa versão.', groups: ['nodeRuntimes'] },
  { id: 'android', name: 'Android', what: 'Android SDK, Java e o emulador que o Runner criou.', effect: 'Para rodar no Android de novo, instale em Ajustes (download de alguns GB). Seus aparelhos e os emuladores que você criou não mudam.', groups: ['androidSdk', 'androidEmulator', 'jdks'] },
  { id: 'iphone', name: 'iPhone', what: 'CocoaPods e o app de controle que o Runner coloca no iPhone e no Simulador.', effect: 'O app de controle é refeito na próxima sessão; o CocoaPods volta pelo botão Instalar CocoaPods, em Ajustes.', groups: ['iosTools'] },
  { id: 'records', name: 'Registros e gravações das sessões', what: 'Logs, recibos, relatórios, evidências e gravações de tela.', effect: 'As sessões encerradas somem da lista de Sessões.', groups: ['sessionRecords', 'evidence'] },
  { id: 'copies', name: 'Cópias do Live Reload', what: 'Cópias dos projetos que o Live Reload usa.', effect: 'A próxima execução com Live Reload usa a pasta do projeto.', groups: ['workingCopies'] },
];
const ITEMS = ALL_ITEMS.filter(item => item.id !== 'iphone' || hostIsMac);
const GROUP_IDS = ITEMS.flatMap(item => item.groups);
const STAYS = 'Ficam: sessões em andamento, cópias com alterações suas, o app, as configurações e as senhas salvas.';

const gb = (bytes: number) => bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} GB` : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
const reasonOf = (code: string) => ['EPERM', 'EACCES'].includes(code) ? 'o sistema negou a permissão' : ['EBUSY', 'ENOTEMPTY'].includes(code) ? 'a pasta está em uso' : 'o sistema recusou';
const nameOf = (group: string) => ITEMS.find(item => item.groups.includes(group))?.name ?? group;
const blockedText = (holders: Holder[], names: Record<string, string>, installing: boolean) => {
  const list = (items: Holder[]) => new Intl.ListFormat('pt-BR').format(items.map(item => names[item.repositoryId ?? '']?.trim() || 'Projeto'));
  const running = holders.filter(item => !item.uncertain), unsure = holders.filter(item => item.uncertain);
  return [running.length ? `Em andamento: ${list(running)}.` : '', unsure.length ? `Sem confirmar que parou: ${list(unsure)}.` : '', holders.length ? '' : installing ? 'Há uma instalação em andamento.' : 'Há uma sessão em andamento.'].filter(Boolean).join(' ');
};
const sized = (measure: Measure | undefined): Entry | undefined => measure && 'bytes' in measure ? measure : undefined;
const sum = (item: Item, usage: Record<string, Measure>, field: 'bytes' | 'freed') => item.groups.reduce((total, group) => total + (sized(usage[group])?.[field] ?? 0), 0);

/** What the Runner holds, item by item, and what to clear: each choice says what happens after it goes; nothing is removed before the person confirms. */
export function FreeSpace({ needsAttention = false, active = true, onOpenSessions }: { needsAttention?: boolean; active?: boolean; onOpenSessions?: () => void }) {
  const [opened, setOpened] = useState(false);
  const [reload, setReload] = useState(0);
  const [usage, setUsage] = useState<Record<string, Measure>>({});
  const [chosen, setChosen] = useState<Set<string>>(() => new Set());
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failures, setFailures] = useState<string[]>([]);
  const [holders, setHolders] = useState<Holder[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [kept, setKept] = useState<Kept[]>([]);
  const [installing, setInstalling] = useState(false);
  useEffect(() => {
    if (!opened || !active) return;
    let live = true;
    for (const id of GROUP_IDS) {
      window.runner.invoke('cache.estimate', { groups: [id] }).then(
        result => { if (live) { setUsage(current => ({ ...current, [id]: (result as Result).groups[id] ?? { bytes: 0, freed: 0 } })); setHolders((result as Result).blockedBy ?? []); setInstalling(Boolean((result as Result).installing)); if (id === 'workingCopies') setKept((result as Result).kept ?? []); } },
        error => { if (live) setUsage(current => ({ ...current, [id]: { failure: messageFor(errorOf(error).code) } })); });
    }
    window.runner.invoke('catalog.list', {}).then(items => {
      if (live && Array.isArray(items)) setNames(Object.fromEntries(items.flatMap((item: { id?: string; manifest?: { displayName?: string } }) => item?.id && item.manifest?.displayName ? [[item.id, item.manifest.displayName]] : [])));
    }, () => {});
    return () => { live = false; };
  }, [opened, active, reload]);
  // A session starting, stopping or removed changes what blocks the cleaning: measure again, once per burst of events.
  useEffect(() => {
    if (!opened || !active) return;
    let pending: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = window.runner.on(message => {
      if (message.event?.startsWith('session.') && pending === undefined) pending = setTimeout(() => { pending = undefined; setReload(count => count + 1); }, 1500);
    });
    return () => { clearTimeout(pending); unsubscribe(); };
  }, [opened, active]);
  const picked = ITEMS.filter(item => chosen.has(item.id) && sum(item, usage, 'freed') > 0);
  const total = picked.reduce((amount, item) => amount + sum(item, usage, 'freed'), 0);
  const measuring = GROUP_IDS.filter(id => usage[id] === undefined).length;
  const anyFreeable = ITEMS.some(item => sum(item, usage, 'freed') > 0);
  const label = total ? `Liberar ${gb(total)}` : 'Liberar espaço';
  async function prune() {
    setConfirming(false); setBusy(true); setMessage(''); setFailures([]);
    try {
      const result = await window.runner.invoke('cache.prune', { groups: picked.flatMap(item => item.groups) }) as Result;
      setMessage(`${gb(result.bytesFreed)} liberados.`);
      setFailures(result.failed.map(item => `${nameOf(item.group)}: ${item.name} continua ocupando espaço porque ${reasonOf(item.code)} (${item.code}).`));
      setReload(count => count + 1);
    } catch (error) { setFailures([messageFor(errorOf(error).code)]); }
    finally { setBusy(false); }
  }
  const row = (item: Item) => {
    const measures = item.groups.map(group => usage[group]), entries = measures.map(sized);
    const pending = measures.some(measure => measure === undefined), unmeasured = measures.some(measure => measure && 'failure' in measure);
    const bytes = sum(item, usage, 'bytes');
    const freed = sum(item, usage, 'freed'), freeable = freed > 0;
    const blocked = !freeable && entries.some(entry => entry?.blocked === 'live-session');
    const emulatorOn = !freeable && entries.some(entry => entry?.blocked === 'in-use');
    // Only what can go is listed: an item held by a running session or emulator stays, saying when it frees up.
    if (!pending && !unmeasured && !(bytes && (freeable || blocked || emulatorOn))) return null;
    const keptNote = item.id === 'copies' ? kept.map(copy => `Fica: ${names[copy.repositoryId]?.trim() || 'Projeto'}, ${copy.reason === 'UNSAVED' ? 'tem alterações suas' : 'em uso por uma sessão'}.`).join(' ') : '';
    const waitEmulator = emulatorOn && !blocked && 'Fica disponível quando o emulador desligar.';
    const partial = item.id !== 'copies' && freeable && freed < bytes && `${gb(bytes - freed)} em uso ficam.`;
    const size = pending ? 'Calculando…' : unmeasured ? 'Não medido' : gb(bytes);
    const detail = [item.what, item.effect, partial, keptNote, waitEmulator].filter(Boolean).join(' ');
    return <li key={item.id}>
      <label className="check-line"><input type="checkbox" checked={freeable && chosen.has(item.id)} disabled={!freeable || busy}
          onChange={event => setChosen(current => { const next = new Set(current); if (event.target.checked) next.add(item.id); else next.delete(item.id); return next; })} />{item.name}</label>
      <strong>{size}</strong>
      <small className="hint">{detail}</small>
    </li>;
  };
  const failed = Object.values(usage).some(measure => 'failure' in measure);
  const waiting = ITEMS.filter(item => sum(item, usage, 'freed') === 0 && item.groups.some(group => sized(usage[group])?.blocked === 'live-session') && sum(item, usage, 'bytes') > 0);
  return <Disclosure icon={HardDrive} summaryId="free-space-title" summary="Liberar espaço" openWhen={needsAttention} onOpen={() => { setOpened(true); setReload(count => count + 1); }}>
    <div className="free-space">
      <h3 className="free-space-title">O que o Runner ocupa{measuring > 0 && opened ? ' · calculando…' : ''}</h3>
      {waiting.length > 0 && <div className="notice" data-tone="warn" role="status" data-testid="free-space-blockers"><span>{blockedText(holders, names, installing)} {new Intl.ListFormat('pt-BR').format(waiting.map(item => item.name))} {waiting.length === 1 ? 'fica disponível' : 'ficam disponíveis'} quando {holders.length === 1 ? 'ela parar' : 'elas pararem'}.</span>
        {onOpenSessions && <button type="button" onClick={onOpenSessions}>Ver sessões</button>}</div>}
      <ul className="free-space-groups" aria-label="O que o Runner ocupa">{ITEMS.map(row)}</ul>
      {failed && <div role="alert" className="notice"><span>Não foi possível medir alguns grupos.</span><button type="button" onClick={() => setReload(count => count + 1)}>Tentar de novo</button></div>}
      {measuring === 0 && !anyFreeable && <p className="hint">{needsAttention ? 'O disco está quase cheio, mas os dados do Runner já estão limpos. Libere espaço em outros arquivos ou programas.' : 'Não há nada para liberar agora.'}</p>}
      {anyFreeable && <div className="actions"><button type="button" id="free-space-run" disabled={busy || !total} aria-busy={busy} onClick={() => setConfirming(true)}>{busy ? 'Liberando…' : label}</button></div>}
      {anyFreeable && !total && !busy && <p className="hint">Marque o que quer liberar.</p>}
      <p aria-live="polite" className="hint">{message}</p>
      {failures.length > 0 && <div role="alert"><ul className="free-space-failures">{failures.map(text => <li key={text}>{text}</li>)}</ul></div>}
    </div>
    <ConfirmDialog open={confirming} title={`${label}?`} confirmLabel={label} onConfirm={() => { void prune(); }} onCancel={() => setConfirming(false)}>
      <div className="free-space-confirm">
        <ul className="free-space-groups" aria-label="O que será apagado">{picked.map(item => <li key={item.id}><span className="free-space-name">{item.name}</span><strong>{gb(sum(item, usage, 'freed'))}</strong><small className="hint">{item.effect}</small></li>)}</ul>
        <p className="hint">{STAYS}</p>
        <p>Não dá para desfazer.</p>
      </div>
    </ConfirmDialog>
  </Disclosure>;
}
