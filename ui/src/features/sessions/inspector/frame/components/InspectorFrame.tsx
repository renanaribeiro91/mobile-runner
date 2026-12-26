import { useEffect, useState } from 'react';
import { INSPECTOR_TABS } from '../../../../../../../src/contexts/observation/domain/inspector/inspector-text.constants.mjs';
import { TabNotice } from '../../../workspace/tabs/components/TabNotice';
import { FRAME_DEADLINE_MS, FRAME_TIMEOUT } from '../constants/inspector.constants.ts';

/** One DevTools panel: loading until the frame answers, failed (with a retry) when it errors or does not load within the deadline. */
export function InspectorFrame({ title, src }: { title: string; src: string }) {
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
