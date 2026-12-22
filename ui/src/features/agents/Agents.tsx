import { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, ExternalLink, Plug, RefreshCw, ShieldCheck, Unplug } from 'lucide-react';
import { explain } from '../../runner-error';
import { activityText, agentLabels, stateLabels, type AgentName, type AgentState } from './agent-commands';
import { CheckRow } from '../check-row';
import { Copiloto, type CopilotoState } from './Copiloto';
import { Skeleton } from '../skeleton';
import { hostIsMac } from '../platform-labels';

type AccessItem = { id: string; title: string; purpose: string; detail?: string; state: 'missing'; action?: string; steps?: string[]; url?: string };
type AccessGroup = { id: string; name: string; items: AccessItem[] };

const REFRESH_MS = 5000;
const ACTIVITY_MS = 3000;
const icons = { claude: Bot };

export function Agents() {
  const [agents, setAgents] = useState<AgentState[] | null>(null);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState<AgentName | null>(null);
  const [failures, setFailures] = useState<Partial<Record<AgentName, string>>>({});
  const [failure, setFailure] = useState('');
  const [copiloto, setCopiloto] = useState<CopilotoState | null>(null);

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

  // The agent's activity is a cheap read and must not wait for the slow CLI check.
  useEffect(() => {
    const read = () => { if (document.visibilityState === 'visible') void window.runner.invoke('agents.activity', {}).then(result => setActive((result as { active: number }).active)).catch(() => setActive(0)); };
    read();
    const timer = setInterval(read, ACTIVITY_MS);
    document.addEventListener('visibilitychange', read);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', read); };
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => { void refresh(); }, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [refresh]);

  async function change(agent: AgentName, channel: 'agents.connect' | 'agents.disconnect') {
    setBusy(agent);
    setFailures(previous => ({ ...previous, [agent]: undefined }));
    try {
      const updated = await window.runner.invoke(channel, { agent }) as AgentState;
      setAgents(previous => previous?.map(item => item.agent === agent ? updated : item) ?? null);
    } catch (error) { setFailures(previous => ({ ...previous, [agent]: explain(error) })); }
    finally { setBusy(null); }
  }

  const [controlAll, setControlAll] = useState<boolean | null>(null);
  useEffect(() => { window.runner.invoke('settings.get', {}).then(value => setControlAll((value as { agentControlAll?: boolean }).agentControlAll === true)).catch(() => setControlAll(false)); }, []);
  async function changeControlAll(on: boolean) {
    setControlAll(on);
    try { await window.runner.invoke('settings.set', { agentControlAll: on }); } catch (error) { setControlAll(!on); setFailure(explain(error)); }
  }

  const [access, setAccess] = useState<AccessGroup[] | null>(null);
  const [granting, setGranting] = useState('');
  const [grantFailure, setGrantFailure] = useState<{ id: string; message: string } | null>(null);
  const reading = useRef(false);
  // Visibility and focus often arrive together: one read serves both.
  const loadAccess = useCallback(() => {
    if (reading.current) return;
    reading.current = true;
    window.runner.invoke('agents.access', {}).then(result => setAccess((result as { groups: AccessGroup[] }).groups)).catch(() => setAccess(previous => previous ?? [])).finally(() => { reading.current = false; });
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
    const unsubscribe = window.runner.on(message => { if (message.event === 'agents.access') setAccess((message.payload as { groups: AccessGroup[] }).groups); });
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
  async function grant(id: string) {
    setGranting(id); setGrantFailure(null);
    try { await window.runner.invoke('agents.grant', { id }); } catch (error) { setGrantFailure({ id, message: explain(error) }); }
    finally { setGranting(''); loadAccess(); }
  }

  const item = agents?.[0];
  const Icon = item && icons[item.agent];
  const label = item && stateLabels[item.state];
  const working = item !== undefined && busy === item.agent;
  // The tab appears whole: the Claude link, the Copiloto and what to allow arrive together, never one after another.
  if (!failure && (!agents || !copiloto || !access)) return <Skeleton label="Verificando o agente e este computador…" rows={4} />;
  return <section aria-label="Claude Code">
    {failure && <p role="alert">{failure}</p>}
    <div className="agent-access">
      <h2>Conexão com o agente</h2>
      <p className="hint">Deixe o Mobile Runner aberto enquanto o agente trabalha.</p>
    </div>
    {item && Icon && label && <div className="row">
      <Icon size={20} aria-hidden="true" />
      <div className="row-main"><strong>{agentLabels[item.agent]}</strong>
        {item.state === 'not-installed' && item.installUrl && <span><a href={item.installUrl} target="_blank" rel="noreferrer">Ver como instalar</a></span>}
        {failures[item.agent] && <span role="alert">{failures[item.agent]}</span>}</div>
      <span className="badge" data-tone={label.tone}>{label.text}</span>
      {active > 0 && <span className="badge" data-tone="ok" role="status">{activityText(active)}</span>}
      {item.state === 'not-connected' && <button type="button" className="primary" disabled={working} onClick={() => { void change(item.agent, 'agents.connect'); }}><Plug size={16} aria-hidden="true" />{working ? 'Conectando…' : 'Conectar'}</button>}
      {item.state === 'outdated' && <button type="button" className="primary" disabled={working} onClick={() => { void change(item.agent, 'agents.connect'); }}><RefreshCw size={16} aria-hidden="true" />{working ? 'Atualizando…' : 'Atualizar conexão'}</button>}
      {item.state === 'connected' && <button type="button" disabled={working} onClick={() => { void change(item.agent, 'agents.disconnect'); }}><Unplug size={16} aria-hidden="true" />Desconectar</button>}
    </div>}
    {item && item.state !== 'not-installed' && copiloto?.available && <div className="agent-access"><h2>Copiloto</h2></div>}
    {item && item.state !== 'not-installed' && copiloto && <Copiloto copiloto={copiloto} onChange={setCopiloto} />}
    {controlAll !== null && <div className="agent-access">
      <h2>Agente mexendo no app</h2>
      <div className="agent-control">
        <label className="check-line"><input type="checkbox" role="switch" checked={controlAll} onChange={event => { void changeControlAll(event.target.checked); }} /><strong>Controle pelo agente em todas as sessões</strong></label>
        <p className="hint">{hostIsMac ? 'Ligada, toda sessão já começa com o controle do aparelho ligado. Desligada, o controle só liga quando o agente agir pela primeira vez na sessão; até lá, no iPhone e no Simulador nada do Runner roda no aparelho. Em cada sessão você pode ligar ou desligar só aquela.'
          : 'Ligada, toda sessão já começa com o controle do aparelho ligado. Desligada, o controle só liga quando o agente agir pela primeira vez na sessão. Em cada sessão você pode ligar ou desligar só aquela.'}</p>
      </div>
    </div>}
    {access && access.length > 0 && <div className="agent-access">
      <h2>O que liberar</h2>
      {access.length === 1 && access[0].id === 'computer' && access[0].items.length === 0 ? <p className="hint">✓ Nada a liberar neste Mac</p>
        : access.map(group => <section key={group.id} aria-label={group.name}>
          <h3>{group.name}</h3>
          {group.items.length === 0 ? <p className="hint">✓ Pronto para o agente</p> : <ul className="checks">{group.items.map(entry => <CheckRow key={entry.id} state={entry.state} label="Falta liberar" title={entry.title}
            action={entry.action ? <button type="button" disabled={granting === entry.id} onClick={() => { void grant(entry.id); }}><ShieldCheck size={16} aria-hidden="true" />{entry.action}</button>
              : entry.url ? <a href={entry.url} target="_blank" rel="noreferrer"><ExternalLink size={14} aria-hidden="true" />Ver como fazer</a> : undefined}>
            <span>{entry.purpose}</span>
            {entry.detail && <span>{entry.detail}</span>}
            {grantFailure?.id === entry.id && <span role="alert">{grantFailure.message}</span>}
            {entry.steps && <ol className="access-steps">{entry.steps.map(step => <li key={step}>{step}</li>)}</ol>}
          </CheckRow>)}</ul>}
        </section>)}
    </div>}
  </section>;
}
