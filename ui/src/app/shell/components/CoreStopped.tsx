import { useState } from 'react';
import { invoke } from '../../../shared/runner/model/runner';
import { useRunner } from '../../../shared/runner/hooks/use-runner';

/** The core fell over too often to be restarted: every screen would fail on its own, so the app says it once and offers the way back. */
export function CoreStopped() {
  const [stopped, setStopped] = useState(false);
  useRunner('core.stopped', () => setStopped(true));
  return stopped && <div className="notice" role="alert" data-tone="warn" data-testid="core-stopped"><span>O Runner parou de responder e as sessões foram encerradas.</span>
    <button type="button" onClick={() => { void invoke('app.relaunch', {}); }}>Reabrir o Runner</button></div>;
}
