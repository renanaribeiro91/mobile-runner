import { invoke } from '../../../../../shared/runner/model/runner';
import { useState } from 'react';
import { RefreshCw, RotateCcw } from 'lucide-react';
import { SessionNotice } from '../../../workspace/notices/components/SessionNotice';
import { iconSize } from '../../../../../shared/icons/constants/icons.constants';
import { messageFor, explain } from '../../../../../shared/runner/model/runner-error';
import type { Op } from '../types/page-stopped-notice.types';

/** The app runs but its page stopped: the two ways back are the same ops the agent calls through device_app (relaunch, launch). */
export function PageStoppedNotice({ sessionId }: { sessionId: string }) {
  const [busy, setBusy] = useState<Op | ''>('');
  const [failure, setFailure] = useState('');
  async function run(op: Op) {
    setBusy(op); setFailure('');
    try { await invoke('device.operate', { sessionId, kind: 'app', op }); }
    catch (error) { setFailure(explain(error)); }
    finally { setBusy(''); }
  }
  return <SessionNotice alert tone="warn" title="A página do app parou" testId="page-stopped" action={<>
    <button type="button" disabled={busy !== ''} onClick={() => { void run('relaunch'); }}><RefreshCw size={iconSize.md} aria-hidden="true" />Recarregar o app</button>
    <button type="button" disabled={busy !== ''} onClick={() => { void run('launch'); }}><RotateCcw size={iconSize.md} aria-hidden="true" />Abrir de novo</button>
  </>}>{failure || messageFor('APP_PAGE_STOPPED')}</SessionNotice>;
}
