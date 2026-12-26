import { useEffect, useState } from 'react';
import { Database, Layers, SquareMousePointer } from 'lucide-react';
import { iconSize } from '../../../../../shared/icons/components/icons';
import { INSPECTOR_TABS } from '../../../../../../../src/contexts/observation/domain/inspector/inspector-text.constants.mjs';
import { SessionNotice } from '../../../workspace/notices/components/SessionNotice';
import { TabNotice } from '../../../workspace/tabs/components/TabNotice';
import { StoragePanel } from '../../../storage/table/components/StoragePanel';
import { StorePanel } from '../../../store/components/StorePanel';
import { FRAME_DEADLINE_MS, FRAME_TIMEOUT } from '../constants/inspector.constants.ts';
import type { Tab } from '../types/inspector.types';
import { useInspectorAddress } from '../hooks/use-inspector-address';
import { useRunnerTheme } from '../hooks/use-runner-theme';
import { runnerTokens } from '../model/runner-look';

/** Console and network live in the Logs and the page's measures in Desempenho; the inspector only holds what they do not show. */
const tabs: [Tab, string, typeof Database][] = [['elements', INSPECTOR_TABS.elements.label, SquareMousePointer], ['storage', INSPECTOR_TABS.storage.label, Database], ['store', INSPECTOR_TABS.store.label, Layers]];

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
export function Inspector({ sessionId, live, platform, active = true }: { sessionId: string; live: boolean; platform?: string; /** False while another tab or page is in front: the page's events stop reaching the frontend and the store stops being read. */ active?: boolean; }) {
  const [tab, setTab] = useState<Tab>('elements');
  const { address, problem, connecting, restarting, connect } = useInspectorAddress(sessionId, active);
  const theme = useRunnerTheme();

  return <section className="inspector" aria-label="Inspetor da sessão" data-testid="inspector">
    <header className="inspector-bar">
      <div className="inspector-tabs" role="tablist" aria-label="Painéis do inspetor">
        {tabs.map(([id, label, Icon]) => <button key={id} type="button" role="tab" id={`inspector-tab-${id}`} aria-selected={tab === id} aria-controls={`inspector-panel-${id}`} onClick={() => setTab(id)}>
          <Icon size={iconSize.md} aria-hidden="true" />{label}</button>)}
      </div>
    </header>
    {!live && <SessionNotice tone="info" title="Sessão parada">O inspetor só lê uma sessão em execução.</SessionNotice>}
    <div className="inspector-body">
      <div role="tabpanel" id="inspector-panel-elements" aria-labelledby="inspector-tab-elements" hidden={tab !== 'elements'} className="inspector-frame">
        {live && tab === 'elements' && restarting && <SessionNotice tone="info" title="O app reiniciou: reconectando." testId="inspector-restarting-elements">O inspetor volta sozinho assim que a página do app abrir de novo.</SessionNotice>}
        {live && tab === 'elements' && problem && <TabNotice tab="elements" problem={problem} onRetry={() => void connect()} />}
        {tab === 'elements' && connecting && !problem && <p className="inspector-loading" role="status">Abrindo {INSPECTOR_TABS.elements.label}…</p>}
        {address && live && <InspectorFrame title="Inspetor: Elementos" src={`${address}&panel=elements&theme=${theme}&tokens=${runnerTokens()}`} />}
      </div>
      <div role="tabpanel" id="inspector-panel-storage" aria-labelledby="inspector-tab-storage" hidden={tab !== 'storage'}>{tab === 'storage' && <StoragePanel sessionId={sessionId} platform={platform} />}</div>
      <div role="tabpanel" id="inspector-panel-store" aria-labelledby="inspector-tab-store" hidden={tab !== 'store'}>{tab === 'store' && <StorePanel sessionId={sessionId} live={live && active} />}</div>
    </div>
  </section>;
}
