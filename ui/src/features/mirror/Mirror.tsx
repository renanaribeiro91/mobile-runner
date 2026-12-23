import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeftRight, Camera, Circle, MonitorPlay, RefreshCw } from 'lucide-react';
import { explain, failure } from '../../runner-error';
import { watchDevices } from '../device-watch';
import { hostIsMac } from '../platform-labels';
import { iconSize } from '../icons';
import { useRecorder } from '../live-screen/use-recorder';
import { SavedNotice, saveFile, useSaved } from '../saved-file';
import { clock } from '../sessions/DeviceScreen';
import { useWindowTask } from '../window-tasks';
import { phonesImage, phonesStream } from './compose';
import { connectionOf, PhoneTile } from './PhoneTile';
import type { Phone, Tile } from './phone.types';
import './mirror.css';

type Found = { limit: number; phones: Phone[] };
const LIVE_WAIT_MS = 30000;
const SHOW_WAIT_MS = 6000;

/** Real phones side by side, with no project and no session: to compare, to present and to record both in one video. */
export function Mirror({ title, active, onOpenGuide }: { title: ReactNode; active: boolean; onOpenGuide: (file: string) => void }) {
  const [found, setFound] = useState<Found | null>(null);
  const [on, setOn] = useState<Phone[]>([]);
  const [presenting, setPresenting] = useState(false);
  const [notice, setNotice] = useState('');
  const [held, setHeld] = useState(0);
  const [saved, setSaved] = useSaved();
  const tiles = useRef(new Map<string, Tile>());
  const [liveCount, setLiveCount] = useState(0);
  // The order as of now: two requests in a row see each other before the screen repaints.
  const order = useRef(on);
  const place = useCallback((next: Phone[]) => { order.current = next; setOn(next); }, []);
  const ordered = () => order.current.flatMap(phone => tiles.current.get(phone.id) ?? []);
  const onTile = useCallback((id: string, tile: Tile | null) => {
    if (tile) tiles.current.set(id, tile); else tiles.current.delete(id);
    setLiveCount([...tiles.current.values()].filter(item => item.live).length);
  }, []);
  const read = useCallback(async () => {
    try { const next = await window.runner.invoke('mirror.phones', {}) as Found; setFound(next); setNotice(''); return next; }
    catch (error) { setNotice(explain(error)); return null; }
  }, []);
  useEffect(() => {
    if (!active) return;
    void read();
    // Each platform has its own callback: the core watches only what some screen asks for.
    const changed = () => { void read(); };
    const stops = [watchDevices(changed, 'android'), ...(hostIsMac ? [watchDevices(() => { void read(); }, 'ios')] : [])];
    return () => { for (const stop of stops) stop(); };
  }, [active, read]);

  const { recording, elapsed, toggle, begin, finish } = useRecorder({ name: 'espelhamento-gravacao', source: () => phonesStream(ordered), setNotice, setSaved });
  const capture = useCallback(async () => {
    const file = await saveFile(undefined, 'png', 'espelhamento-captura', await phonesImage(order.current.flatMap(phone => tiles.current.get(phone.id) ?? [])));
    setSaved(file); setNotice('');
    return file;
  }, [setSaved]);
  const remove = (id: string) => place(order.current.filter(phone => phone.id !== id));
  useEffect(() => { if (!on.length) { setPresenting(false); if (recording) void finish().catch(() => {}); } }, [on.length, recording, finish]);
  useEffect(() => {
    if (!presenting) return;
    const leave = (event: KeyboardEvent) => { if (event.key === 'Escape') setPresenting(false); };
    window.addEventListener('keydown', leave);
    return () => window.removeEventListener('keydown', leave);
  }, [presenting]);

  const allLive = async () => {
    for (const end = Date.now() + LIVE_WAIT_MS; Date.now() < end; await new Promise(resolve => setTimeout(resolve, 200))) {
      const items = ordered();
      if (order.current.length && items.length === order.current.length && items.every(item => item.live)) return;
    }
    throw failure(order.current.length ? 'MIRROR_NOT_LIVE' : 'MIRROR_EMPTY');
  };
  /** What is on screen, and which phones still have no picture: the agent never takes a phone that is opening for one that shows. */
  const showing = () => { const opening = order.current.filter(phone => !tiles.current.get(phone.id)?.live).map(phone => phone.name); return { showing: order.current.map(phone => phone.name), ...(opening.length ? { opening } : {}) }; };
  // The agent asks for the same actions the buttons run.
  useWindowTask('mirror', async payload => {
    if (payload.action === 'show') {
      const list = await read();
      const phone = list?.phones.find(item => item.id === payload.device);
      if (!list || !phone) throw failure('DEVICE_UNREACHABLE');
      if (!order.current.some(item => item.id === phone.id)) {
        if (order.current.length >= list.limit) throw failure('MIRROR_LIMIT');
        place([...order.current, phone]);
      }
      for (const end = Date.now() + SHOW_WAIT_MS; Date.now() < end && !tiles.current.get(phone.id)?.live;) await new Promise(resolve => setTimeout(resolve, 100));
      return showing();
    }
    if (payload.action === 'hide') { remove(String(payload.device)); return showing(); }
    if (payload.action === 'record_stop') return finish();
    setHeld(count => count + 1);
    try {
      await allLive();
      if (payload.action === 'capture') return await capture();
      await begin();
      return { recording: true };
    } finally { setHeld(count => count - 1); }
  });

  const limit = found?.limit ?? 0;
  const free = (found?.phones ?? []).filter(phone => !on.some(item => item.id === phone.id));
  const add = (phone: Phone) => { if (order.current.length < limit && !order.current.some(item => item.id === phone.id)) place([...order.current, phone]); };
  return <div className="mirror" data-presenting={presenting || undefined}>
    <header className="mirror-head">{title}
    {on.length > 0 && <div className="mirror-actions" role="toolbar" aria-label="Ações do espelhamento">
      {on.length > 1 && <button type="button" onClick={() => place([...order.current].reverse())}><ArrowLeftRight size={iconSize.md} aria-hidden="true" />Trocar os lados</button>}
      <button type="button" disabled={!liveCount} title={on.length > 1 ? 'Salva uma imagem só, com os celulares lado a lado' : 'Salva uma imagem da tela'} onClick={() => { void capture().catch(error => setNotice(explain(error))); }}><Camera size={iconSize.md} aria-hidden="true" />Capturar</button>
      <button type="button" className="recording-toggle" aria-pressed={Boolean(recording)} disabled={!liveCount && !recording} title={on.length > 1 ? 'Grava um vídeo só, com os celulares lado a lado' : 'Grava um vídeo da tela'} onClick={toggle}>
        {recording ? <><span className="rec-dot" aria-hidden="true" />Parar gravação · {clock(elapsed)}</> : <><Circle size={iconSize.md} aria-hidden="true" />Gravar</>}</button>
      <button type="button" className="primary" title="Mostra só os celulares, com fundo limpo. Antes, ligue o Não Perturbe neles: as notificações aparecem aqui." onClick={() => setPresenting(true)}><MonitorPlay size={iconSize.md} aria-hidden="true" />Apresentar</button>
    </div>}</header>
    {on.length === 0 && <p className="page-description">Veja a tela dos seus celulares aqui, lado a lado, para comparar, apresentar ou gravar.</p>}
    {notice && <p className="mirror-notice" role="status">{notice}</p>}
    {saved && !presenting && <SavedNotice saved={saved} />}
    <section className="mirror-stage" aria-label="Celulares espelhados">
      {on.map(phone => <PhoneTile key={phone.id} phone={phone} keep={Boolean(recording) || held > 0} onTile={onTile} onRemove={() => remove(phone.id)} />)}
      {found && on.length < limit && <div className="mirror-slot mirror-add">
        <h2>{on.length ? 'Colocar outro ao lado' : 'Escolha um celular'}</h2>
        <p>{on.length ? 'Para comparar ou apresentar os dois juntos.' : 'Ligue pelo cabo ou use um já autorizado na mesma rede Wi-Fi. Não precisa de projeto nem de sessão.'}</p>
        {free.length > 0 ? <ul className="mirror-phones">{free.map(phone => <li key={phone.id}>
          <div><strong>{phone.name}</strong><span data-missing={!phone.ready || undefined}>{phone.missing ?? connectionOf(phone)}</span></div>
          {phone.ready && <button type="button" className={on.length ? undefined : 'primary'} aria-label={`Espelhar ${phone.name}`} onClick={() => add(phone)}>Espelhar</button>}
        </li>)}</ul> : <p className="mirror-none">{on.length ? 'Nenhum outro celular encontrado.' : 'Nenhum celular encontrado.'} {hostIsMac ? 'No Android, ligue a Depuração USB. No iPhone, desbloqueie e toque em Confiar.' : 'No celular, ligue a Depuração USB e aceite o aviso que aparece nele.'}</p>}
        <div className="mirror-help"><button type="button" onClick={() => { void read(); }}><RefreshCw size={iconSize.sm} aria-hidden="true" />Procurar de novo</button>
          <button type="button" className="link" onClick={() => onOpenGuide('espelhamento.md')}>Como preparar o celular</button></div>
      </div>}
    </section>
    {presenting && <button type="button" className="mirror-leave" onClick={() => setPresenting(false)}>Sair (Esc)</button>}
  </div>;
}
