import { useCallback, useEffect, useRef, useState } from 'react';
import { Crosshair, Database, Layers, SquareMousePointer } from 'lucide-react';
import { iconSize } from '../icons';
import { INSPECTOR_TABS } from '../../../../src/domain/inspector-text.mjs';
import { SessionNotice } from './SessionNotice';
import { TabNotice, problemOf, type TabProblem } from './TabNotice';
import { StoragePanel } from './StoragePanel';
import { StorePanel } from './StorePanel';

type Tab = 'elements' | 'storage' | 'store';
/** Console and network live in the Logs and the page's measures in Desempenho; the inspector only holds what they do not show. */
const tabs: [Tab, string, typeof Database][] = [['elements', INSPECTOR_TABS.elements.label, SquareMousePointer], ['storage', INSPECTOR_TABS.storage.label, Database], ['store', INSPECTOR_TABS.store.label, Layers]];

/** The Runner's own colours, handed to the DevTools frontend in the address so it wears the same surfaces, lines and text instead of its own grays. */
const runnerTokens = () => { const style = getComputedStyle(document.documentElement); const read = (name: string) => style.getPropertyValue(name).trim();
  return encodeURIComponent(JSON.stringify({ base: read('--surface-2'), panel: read('--surface'), raised: read('--surface-hover'), selected: read('--surface-active'), line: read('--line'), text: read('--text'), muted: read('--muted'), accent: read('--accent') })); };

/** How long the DevTools frontend has to load before the tab says it did not open: the person is never left on an endless "Abrindo". */
const FRAME_DEADLINE_MS = 20000;
const FRAME_TIMEOUT: TabProblem = { kind: 'failed', reason: 'O inspetor não abriu a tempo.' };

/** The DevTools frontend follows the Runner's theme: the resolved dark or light, read from the page and kept current. */
const runnerTheme = () => { const theme = document.documentElement.dataset.theme; return theme === 'light' || (theme === 'auto' && !matchMedia('(prefers-color-scheme: dark)').matches) ? 'light' : 'dark'; };

/** One DevTools panel: loading until the frame answers, failed (with a retry) when it errors or does not load within the deadline. */
function InspectorFrame({ title, src }: { title: string; src: string }) {
  const [state, setState] = useState<'loading' | 'loaded' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new address or a retry starts the deadline again.
  useEffect(() => {
    setState('loading');
    const timer = setTimeout(() => setState(current => current === 'loading' ? 'failed' : current), FRAME_DEADLINE_MS);
    return () => clearTimeout(timer);
  }, [src, attempt]);
  return <>
    {state === 'loading' && <p className="inspector-loading" role="status">Abrindo {INSPECTOR_TABS.elements.label}…</p>}
    {state === 'failed' && <TabNotice tab="elements" problem={FRAME_TIMEOUT} onRetry={() => setAttempt(count => count + 1)} />}
    {state !== 'failed' && <iframe key={attempt} title={title} src={src} onLoad={() => setState('loaded')} onError={() => setState('failed')} />}
  </>;
}

/** The session's inspector: the packaged DevTools frontend (Elements with CSS) plus the Runner's own Storage and Store panels. The frontend loads only on the first open. */
export function Inspector({ sessionId, live, platform, active = true, pick }: { sessionId: string; live: boolean; platform?: string; /** False while another tab or page is in front: the page's events stop reaching the frontend and the store stops being read. */ active?: boolean; /** Picking on the mirrored screen: present only when the session has one. */ pick?: { active: boolean; toggle: () => void } }) {
  const [tab, setTab] = useState<Tab>('elements');
  const [address, setAddress] = useState('');
  const [problem, setProblem] = useState<TabProblem | null>(null);
  const [connecting, setConnecting] = useState(true);
  const [restarting, setRestarting] = useState(false);
  const current = tab;
  const [theme, setTheme] = useState(runnerTheme);
  useEffect(() => {
    const watch = new MutationObserver(() => setTheme(runnerTheme()));
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => watch.disconnect();
  }, []);
  // Answers can come back out of order: only the latest ask sets the address.
  const asked = useRef(0);
  const connect = useCallback(() => {
    const mine = ++asked.current;
    setConnecting(true); setProblem(null);
    return window.runner.invoke('inspector.open', { sessionId }).then(result => {
      if (mine !== asked.current) return;
      const { url } = result as { url?: unknown };
      if (typeof url !== 'string' || !/^http:\/\/127\.0\.0\.1:\d+\//.test(url)) throw new Error('Invalid inspector address');
      setAddress(url);
    }, failure => { if (mine === asked.current) setProblem(problemOf(failure)); }).finally(() => { if (mine === asked.current) setConnecting(false); });
  }, [sessionId]);

  // The app dropped the page the inspector reads (it restarted or reloaded): say so, and open a fresh inspector as soon as the page is back.
  useEffect(() => window.runner.on(message => {
    const { sessionId: id, state } = (message.payload ?? {}) as { sessionId?: string; state?: string };
    if (message.event !== 'inspector.state' || id !== sessionId) return;
    if (state === 'restarting') { setRestarting(true); setAddress(''); }
    else if (state === 'ready') { setRestarting(false); void connect(); }
  }), [sessionId, connect]);

  const wasActive = useRef(true);
  useEffect(() => {
    if (active === wasActive.current) return;
    wasActive.current = active;
    void window.runner.invoke('inspector.pause', { sessionId, paused: !active }).catch(() => {});
  }, [active, sessionId]);
  useEffect(() => {
    void connect();
    return () => { void window.runner.invoke('inspector.close', { sessionId }).catch(() => {}); };
  }, [connect, sessionId]);

  return <section className="inspector" aria-label="Inspetor da sessão" data-testid="inspector">
    <header className="inspector-bar">
      <div className="inspector-tabs" role="tablist" aria-label="Painéis do inspetor">
        {tabs.map(([id, label, Icon]) => <button key={id} type="button" role="tab" id={`inspector-tab-${id}`} aria-selected={current === id} aria-controls={`inspector-panel-${id}`} onClick={() => setTab(id)}>
          <Icon size={iconSize.md} aria-hidden="true" />{label}</button>)}
      </div>
      {pick && current === 'elements' && <button type="button" className="ghost inspector-pick" aria-pressed={pick.active} disabled={!live || !address} title={!live ? 'O inspetor só lê uma sessão em execução.' : !address ? 'O inspetor ainda está abrindo.' : pick.active ? 'Clique na tela do aparelho para escolher; passe o mouse para ver o contorno.' : 'Escolher um elemento na tela do aparelho'} onClick={pick.toggle}><Crosshair size={iconSize.md} aria-hidden="true" />Selecionar</button>}
    </header>
    {!live && <SessionNotice tone="info" title="Sessão parada">O inspetor só lê uma sessão em execução.</SessionNotice>}
    <div className="inspector-body">
      <div role="tabpanel" id="inspector-panel-elements" aria-labelledby="inspector-tab-elements" hidden={current !== 'elements'} className="inspector-frame">
        {live && current === 'elements' && restarting && <SessionNotice tone="info" title="O app reiniciou: reconectando." testId="inspector-restarting-elements">O inspetor volta sozinho assim que a página do app abrir de novo.</SessionNotice>}
        {live && current === 'elements' && problem && <TabNotice tab="elements" problem={problem} onRetry={() => void connect()} />}
        {current === 'elements' && connecting && !problem && <p className="inspector-loading" role="status">Abrindo {INSPECTOR_TABS.elements.label}…</p>}
        {address && live && <InspectorFrame title="Inspetor: Elementos" src={`${address}&panel=elements&theme=${theme}&tokens=${runnerTokens()}`} />}
      </div>
      <div role="tabpanel" id="inspector-panel-storage" aria-labelledby="inspector-tab-storage" hidden={current !== 'storage'}>{current === 'storage' && <StoragePanel sessionId={sessionId} platform={platform} />}</div>
      <div role="tabpanel" id="inspector-panel-store" aria-labelledby="inspector-tab-store" hidden={current !== 'store'}>{current === 'store' && <StorePanel sessionId={sessionId} live={live && active} />}</div>
    </div>
  </section>;
}
