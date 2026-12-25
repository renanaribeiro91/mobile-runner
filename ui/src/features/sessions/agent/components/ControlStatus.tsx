import { invoke } from '../../../../shared/runner/runner';
import { useEffect, useState } from 'react';
import { messageFor } from '../../../../shared/runner/runner-error';
import { SessionNotice, type NoticeTone } from '../../workspace/components/SessionNotice';

type Capabilities = { state?: string; code?: string; reason?: string; action?: 'retry' | 'recheck'; mode?: string; modeCode?: string; openOnNetwork?: boolean };
const ACTIONS = { retry: 'Tentar de novo', recheck: 'Verificar de novo' };
const LOCKED = new Set(['IOS_DEVICE_LOCKED', 'DEVICE_LOCKED']);
const SOON_MS = 3000;
const CALM_MS = 15000;

const NETWORK_OPEN = 'Enquanto o controle do iPhone estiver ativo, o agente no aparelho aceita comandos de quem estiver na mesma rede Wi-Fi, sem senha. Use uma rede de confiança.';

export type ControlNotice = { tone: NoticeTone; title: string; text: string; action?: 'retry' | 'recheck' };

const reasonText = (caps: Capabilities) => `${messageFor(caps.code ?? 'WDA_UNAVAILABLE')}${caps.reason ? ` Motivo: ${caps.reason}.` : ''}`;

/** What to tell about how well the agent can drive the device now, or nothing when all is well. `device` names it; `appConnected` says the app itself is still talking to the Runner. */
export function controlNotices(caps: Capabilities, device: string, appConnected = false): ControlNotice[] {
  const notices: ControlNotice[] = [];
  const action = caps.action;
  const rest = appConnected ? ' O app, os logs e o Live Reload continuam funcionando.' : '';
  if (caps.state === 'preparing') notices.push({ tone: 'info', title: `Preparando o controle de ${device}`, text: 'Na primeira vez leva alguns minutos.' });
  else if (caps.state === 'failed') notices.push({ tone: 'warn', title: `O controle de ${device} não ficou pronto`, text: `${reasonText(caps)}${rest}`, action });
  else if (caps.state === 'notfound') notices.push({ tone: 'warn', title: `${device} não foi encontrado`, text: `${reasonText(caps)}${rest}`, action });
  else if (caps.state === 'busy') notices.push({ tone: 'warn', title: `${device} está em uso por outro programa`, text: `${reasonText(caps)}${rest}`, action });
  else if (LOCKED.has(caps.code ?? '')) notices.push({ tone: 'info', title: `Desbloqueie ${device}`, text: 'A tela está bloqueada. O Runner continua sozinho assim que ela for desbloqueada.' });
  else if (caps.state === 'blocked') notices.push({ tone: 'warn', title: appConnected ? `O app está rodando, mas a tela de ${device} não aparece aqui` : `Sem ver nem tocar na tela de ${device} por aqui`, text: `${reasonText(caps)}${rest}`, action });
  else if (caps.mode === 'mirroring') notices.push({ tone: 'info', title: `Controle limitado de ${device}`, text: caps.modeCode ? messageFor(caps.modeCode) : 'O controle usa o iPhone Mirroring, com limites: toca e lê o texto da tela.' });
  if (caps.openOnNetwork) notices.push({ tone: 'warn', title: 'Rede aberta enquanto o controle está ativo', text: NETWORK_OPEN });
  return notices;
}

/** Shown while control is preparing (never once the screen is live: its first frame is the proof that control is ready), limited or refused; polls the session's controller only if the agent already started it, so looking never starts the device agent. Its action starts the control again in the core. */
export function ControlStatus({ sessionId, device, active, appConnected = false, live = false }: { sessionId: string; device: string; active: boolean; appConnected?: boolean; live?: boolean }) {
  const [caps, setCaps] = useState<Capabilities | null>(null);
  const [retrying, setRetrying] = useState(false);
  useEffect(() => {
    if (!active) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = () => invoke('device.capabilities', { sessionId }).then(
      value => {
        if (!live) return;
        const found = value as Capabilities;
        setCaps(found);
        timer = setTimeout(read, found.state === 'ready' && found.mode !== 'mirroring' && !found.openOnNetwork ? CALM_MS : SOON_MS);
      },
      () => { if (live) timer = setTimeout(read, CALM_MS); });
    void read();
    return () => { live = false; clearTimeout(timer); };
  }, [sessionId, active]);
  async function again() {
    setRetrying(true);
    try { setCaps(await invoke('device.capabilities', { sessionId, retry: true }) as Capabilities); } catch { /* the next read says what is wrong */ } finally { setRetrying(false); }
  }
  const notices = caps ? controlNotices(live && caps.state === 'preparing' ? { ...caps, state: 'ready' } : caps, device, appConnected) : [];
  return <>{notices.map(item => <SessionNotice key={item.title} tone={item.tone} title={item.title} testId="control-status"
    action={item.action && <button type="button" disabled={retrying} onClick={() => { void again(); }}>{ACTIONS[item.action]}</button>}>{item.text}</SessionNotice>)}</>;
}
