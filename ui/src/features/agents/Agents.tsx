import { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, Plug, RefreshCw, ShieldCheck, Unplug } from 'lucide-react';
import { explain } from '../../runner-error';
import { controlStates, platformControl, stateLabels, type AgentState } from './agent-commands';
import { BusyText, useBusy } from '../busy';
import { Copiloto, type CopilotoState } from './Copiloto';
import { Step } from './Step';
import { useAgentActivity } from './use-agent-activity';
import { Skeleton } from '../skeleton';
import { Switch } from '../switch';
import { hostIsMac } from '../platform-labels';

type AccessItem = { id: string; title: string; purpose: string; detail?: string; state: 'ok' | 'missing' | 'unknown'; where: string; action?: string; steps?: string[]; url?: string };
type AccessGroup = { id: string; name: string; items: AccessItem[] };

const REFRESH_MS = 5000;
const accessBadge = { ok: { text: 'Liberado', tone: 'ok' }, missing: { text: 'Falta liberar', tone: 'warn' }, unknown: { text: 'Não conferido', tone: undefined } } as const;
const NO_PHONE = hostIsMac ? 'Ligue um iPhone ou um Android por cabo, ou abra o Simulador ou o Emulador.' : 'Ligue um Android por cabo ou abra o Emulador.';
const CONTROL_ABOUT = 'O agente usa um automatizador no aparelho para ler a tela (botões, textos, campos), tocar, digitar, rolar e tirar print. Ele liga na primeira vez que o agente olhar ou mexer na tela. Logs, rede e inspetor funcionam sem ele. Em cada sessão você escolhe o estado dele; a chave ao lado o deixa ligado desde o início em todas.';
const PLATFORMS = hostIsMac ? ['web', 'android', 'ios'] as const : ['web', 'android'] as const;
const UNREAD = 'Não deu para conferir os acessos agora. O Runner tenta de novo sozinho.';
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export function Agents() {
  const [agents, setAgents] = useState<AgentState[] | null>(null);
  const [failure, setFailure] = useState('');
  const [stepFailure, setStepFailure] = useState('');
  const [copiloto, setCopiloto] = useState<CopilotoState | null>(null);
  const connection = useBusy();
  const activity = useAgentActivity();

  const checking = useRef(false);
  // The CLI check can outlast the interval: the next round waits for the one in progress.
  const refresh = useCallback(async () => {
    if (document.visibilityState !== 'visible' || checking.current) return;
    checking.current = true;
    const status = window.runner.invoke('agents.status', {}).then(result => { setAgents((result as { agents: AgentState[] }).agents); setFailure(''); })
      .catch(error => setFailure(explain(error)));
    const plugin = window.runner.invoke('copiloto.status', {}).then(result => setCopiloto(result as CopilotoState)).catch(() => setCopiloto(previous => previous ?? { available: false, state: 'unknown' }));
    await Promise.all([status, plugin]);
    checking.current = false;
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => { void refresh(); }, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [refresh]);

  const change = (agent: AgentState['agent'], channel: 'agents.connect' | 'agents.disconnect') => connection.run(async () => {
    setStepFailure('');
    try {
      const updated = await window.runner.invoke(channel, { agent }) as AgentState;
      setAgents(previous => previous?.map(item => item.agent === agent ? updated : item) ?? null);
    } catch (error) { setStepFailure(explain(error)); }
  });

  const [controlAll, setControlAll] = useState<boolean | null>(null);
  const [controlFailure, setControlFailure] = useState('');
  useEffect(() => { window.runner.invoke('settings.get', {}).then(value => setControlAll((value as { agentControlAll?: boolean }).agentControlAll === true)).catch(() => setControlAll(false)); }, []);
  async function changeControlAll(on: boolean) {
    setControlAll(on); setControlFailure('');
    try { await window.runner.invoke('settings.set', { agentControlAll: on }); } catch (error) { setControlAll(!on); setControlFailure(explain(error)); }
  }

  const [access, setAccess] = useState<AccessGroup[] | null>(null);
  const [accessUnread, setAccessUnread] = useState(false);
  const [granting, setGranting] = useState('');
  const [grantFailure, setGrantFailure] = useState<{ id: string; message: string } | null>(null);
  const reading = useRef(false);
  // Visibility and focus often arrive together: one read serves both.
  const loadAccess = useCallback(() => {
    if (reading.current) return;
    reading.current = true;
    window.runner.invoke('agents.access', {}).then(result => { setAccess((result as { groups: AccessGroup[] }).groups); setAccessUnread(false); }).catch(() => { setAccess(previous => previous ?? []); setAccessUnread(true); }).finally(() => { reading.current = false; });
  }, []);
  // The Runner watches the phones only while this screen is visible; it pushes each change here instead of being asked.
  useEffect(() => {
    let watching = false;
    const sync = () => {
      const visible = document.visibilityState === 'visible';
      if (visible === watching) return;
      watching = visible;
      void window.runner.invoke('agents.watch', { on: visible }).catch(() => {});
      if (visible) loadAccess();
    };
    const unsubscribe = window.runner.on(message => { if (message.event === 'agents.access') { setAccess((message.payload as { groups: AccessGroup[] }).groups); setAccessUnread(false); } });
    sync();
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('focus', loadAccess);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('focus', loadAccess);
      unsubscribe();
      if (watching) void window.runner.invoke('agents.watch', { on: false }).catch(() => {});
    };
  }, [loadAccess]);
  // A read that failed says so and is tried again by itself; it is never shown as "all ready" or "no phone".
  useEffect(() => {
    if (!accessUnread) return;
    const timer = setInterval(() => { if (document.visibilityState === 'visible') loadAccess(); }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [accessUnread, loadAccess]);
  async function grant(id: string) {
    setGranting(id); setGrantFailure(null);
    try { await window.runner.invoke('agents.grant', { id }); } catch (error) { setGrantFailure({ id, message: explain(error) }); }
    finally { setGranting(''); loadAccess(); }
  }

  // The tab appears whole: the connection, the Copiloto, the accesses and the setting arrive together, never one after another.
  if (!failure && (!agents || !copiloto || !access || controlAll === null)) return <Skeleton label="Verificando o agente e este computador…" rows={4} />;
  const item: AgentState = agents?.[0] ?? { agent: 'claude', state: 'unknown' };
  const label = stateLabels[item.state];
  const connected = item.state === 'connected';
  const working = connection.busy;
  const groups = accessUnread ? [] : access ?? [];
  const missing = groups.flatMap(group => group.items.filter(entry => entry.state === 'missing').map(entry => ({ group, entry })));
  const accessDone = !accessUnread && missing.length === 0;
  const here = (entry: AccessItem, group: AccessGroup) => `${entry.title} · ${group.id === 'computer' ? entry.where.replace(/^No/, 'no') : `${entry.where.replace(/^No/, 'no')} ${group.name.split(' · ')[0]}`}`;
  const pending = [...connected ? [] : ['Conectar o Claude Code'], ...missing.map(({ group, entry }) => here(entry, group))];

  return <>
    <section aria-label="Resumo" className="agent-summary">
      <div className="row">
        <span className="badge" data-tone={pending.length ? 'warn' : accessUnread ? undefined : 'ok'}>{pending.length ? 'Pendente' : accessUnread ? 'Não conferido' : 'Pronto'}</span>
        <div className="row-main"><strong>{pending.length === 0 ? (accessUnread ? 'Acessos não conferidos' : 'Tudo pronto para o agente') : pending.length === 1 ? 'Falta 1 item' : `Faltam ${pending.length} itens`}</strong>
          {(pending.length > 0 || accessUnread) && <span>{[...pending.slice(0, 2), ...accessUnread ? [UNREAD] : []].join('; ')}{pending.length > 2 && ` e mais ${pending.length - 2}`}</span>}</div>
      </div>
      {failure && <p role="alert">{failure}</p>}
    </section>

    <Step name="Conectar o Claude Code" marker={connected ? '✓' : '1'} tone={connected ? 'ok' : 'warn'}
      description="Com a conexão, o Claude Code passa a rodar seus apps, ler a tela, ver logs e rede e tocar no app pelo Runner."
      badge={activity.active ? <span className="badge" data-tone="accent" data-live role="status">Em uso</span> : <span className="badge" data-tone={label.tone}>{label.text}</span>}
      action={item.state === 'not-installed' ? (item.installUrl ? <a href={item.installUrl} target="_blank" rel="noreferrer">Ver como instalar</a> : undefined)
        : item.state === 'not-connected' ? <button type="button" className="primary" disabled={working} aria-busy={working} onClick={() => { void change(item.agent, 'agents.connect'); }}>{working ? <BusyText busy idle="" working="Conectando…" /> : <><Plug size={16} aria-hidden="true" />Conectar</>}</button>
        : item.state === 'outdated' ? <button type="button" className="primary" disabled={working} aria-busy={working} onClick={() => { void change(item.agent, 'agents.connect'); }}>{working ? <BusyText busy idle="" working="Atualizando…" /> : <><RefreshCw size={16} aria-hidden="true" />Atualizar conexão</>}</button>
        : item.state === 'connected' ? <button type="button" disabled={working} aria-busy={working} onClick={() => { void change(item.agent, 'agents.disconnect'); }}>{working ? <BusyText busy idle="" working="Desconectando…" /> : <><Unplug size={16} aria-hidden="true" />Desconectar</>}</button> : undefined}
      alert={stepFailure ? <p role="alert">{stepFailure}</p> : undefined} />

    {copiloto && <Copiloto copiloto={copiloto} usable={item.state !== 'not-installed'} marker="2" onChange={setCopiloto} />}

    <Step name="Acessos no Mac e nos aparelhos" marker={accessDone ? '✓' : '3'} tone={accessUnread ? undefined : accessDone ? 'ok' : 'warn'}
      description="Permissões que o Mac e cada celular precisam para o agente instalar, ver e tocar no app. O Runner confere sozinho enquanto esta aba está aberta."
      badge={<span className="badge" data-tone={accessUnread ? undefined : accessDone ? 'ok' : 'warn'}>{accessUnread ? 'Não conferido' : accessDone ? 'Tudo liberado' : plural(missing.length, 'falta', 'faltam')}</span>}>
      {accessUnread ? <p className="hint">{UNREAD}</p> : groups.map(group => <AccessGroupView key={group.id} group={group} granting={granting} grantFailure={grantFailure} onGrant={id => { void grant(id); }} />)}
      {!accessUnread && groups.every(group => group.id === 'computer') && <div className="access-group"><h3>Nenhum celular conectado</h3><p className="hint">{NO_PHONE}</p></div>}
    </Step>

    <Step name="Controle do aparelho pelo agente" marker="4" description={CONTROL_ABOUT}
      badge={<span className="badge" data-tone={controlAll ? 'ok' : undefined}>{controlAll ? controlStates.on.name : controlStates.auto.name}</span>}
      action={<label className="agent-switch"><span>Ligar em todas</span><Switch checked={controlAll === true} onChange={event => { void changeControlAll(event.target.checked); }} /></label>}
      alert={controlFailure ? <p role="alert">{controlFailure}</p> : undefined}>
      <ul className="agent-list agent-facts">
        {Object.values(controlStates).map(state => <li key={state.name}><strong>{state.name}</strong><span className="hint">{state.text}</span></li>)}
      </ul>
      <ul className="agent-list agent-platforms">{PLATFORMS.map(platform => <li key={platform}><strong>{platformControl[platform].name}</strong><span className="hint">{platformControl[platform].text}</span></li>)}</ul>
    </Step>
  </>;
}

function AccessGroupView({ group, granting, grantFailure, onGrant }: { group: AccessGroup; granting: string; grantFailure: { id: string; message: string } | null; onGrant(id: string): void }) {
  const [title, ...rest] = group.name.split(' · ');
  return <div className="access-group">
    <h3>{title}{rest.length > 0 && <em>{rest.join(' · ')}</em>}</h3>
    {group.items.map(entry => {
      const badge = accessBadge[entry.state];
      const working = granting === entry.id;
      return <div className="row agent-row access-item" key={entry.id}>
        <div className="row-main"><strong>{entry.title}</strong><span>{entry.purpose}</span>{entry.detail && <span>{entry.detail}</span>}</div>
        <span className="hint">{entry.where}</span>
        <div className="agent-badge"><span className="badge" data-tone={badge.tone}>{badge.text}</span></div>
        <div className="agent-action">{entry.state !== 'ok' && (entry.action
          ? <button type="button" disabled={working} aria-busy={working} onClick={() => { onGrant(entry.id); }}>{working ? <BusyText busy idle="" working="Liberando…" /> : <><ShieldCheck size={16} aria-hidden="true" />{entry.action}</>}</button>
          : entry.url ? <a href={entry.url} target="_blank" rel="noreferrer"><ExternalLink size={14} aria-hidden="true" />Ver como fazer</a> : undefined)}</div>
        {grantFailure?.id === entry.id && <p role="alert" className="access-wide">{grantFailure.message}</p>}
        {entry.state === 'missing' && entry.steps && <div className="access-how access-wide"><strong>Como liberar</strong><ol className="access-steps">{entry.steps.map(step => <li key={step}>{step}</li>)}</ol></div>}
      </div>;
    })}
  </div>;
}
