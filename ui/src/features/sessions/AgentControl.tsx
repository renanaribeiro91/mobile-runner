import { useEffect, useState } from 'react';
import { explain } from '../../runner-error';

type Control = { enabled: boolean; state: string; reason?: string };
const SOON_MS = 3000;
const CALM_MS = 15000;
const ABOUT = {
  ios: 'Ligado, o agente pode agir e você pode tocar por aqui. Desligado, nada do Runner roda no aparelho e o agente não age.',
  android: 'Desligado, o agente não age nesta sessão; seu toque continua funcionando.',
};

const stateText = (control: Control) => {
  if (!control.enabled) return 'Desligado';
  if (control.state === 'ready') return 'Ligado';
  if (control.state === 'idle' || control.state === 'preparing') return 'Preparando…';
  return `Indisponível${control.reason ? `: ${control.reason.split('. ')[0].replace(/\.$/, '')}` : ''}`;
};

export function AgentControl({ sessionId, active, platform }: { sessionId: string; active: boolean; platform: 'ios' | 'android' }) {
  const [control, setControl] = useState<Control | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  useEffect(() => {
    if (!active) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = () => window.runner.invoke('device.agentControl', { sessionId }).then(
      value => { if (!live) return; const found = value as Control; setControl(found); timer = setTimeout(read, found.enabled && found.state !== 'ready' ? SOON_MS : CALM_MS); },
      () => { if (live) timer = setTimeout(read, CALM_MS); });
    void read();
    // The agent switching the control on itself is read at once, not at the next calm turn.
    const unsubscribe = window.runner.on(message => {
      const event = message.payload as { sessionId?: string; verb?: string } | undefined;
      if (message.event === 'device.activity' && event?.sessionId === sessionId && (event.verb === 'engage' || event.verb === 'reconnect')) { clearTimeout(timer); void read(); }
    });
    return () => { live = false; clearTimeout(timer); unsubscribe(); };
  }, [sessionId, active]);
  async function change(enabled: boolean) {
    setBusy(true); setFailure('');
    try { setControl(await window.runner.invoke('device.agentControl', { sessionId, enabled }) as Control); } catch (error) { setFailure(explain(error)); } finally { setBusy(false); }
  }
  if (!control) return null;
  return <div className="agent-control" data-testid="agent-control">
    <label className="check-line"><input type="checkbox" role="switch" checked={control.enabled} disabled={busy} onChange={event => { void change(event.target.checked); }} />
      <strong>Controle pelo agente</strong><span className="badge">{stateText(control)}</span></label>
    <p className="hint">{ABOUT[platform]}</p>
    {failure && <p role="alert">{failure}</p>}
  </div>;
}
