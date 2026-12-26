import { invoke } from '../../../../../shared/runner/model/runner';
import { useRunner } from '../../../../../shared/runner/hooks/use-runner';
import { useState } from 'react';
import { ConfirmDialog } from '../../../../../shared/choice/components/ConfirmDialog';
import { explain } from '../../../../../shared/runner/model/runner-error';
import type { Request } from '../types/agent-approval.types';
import { isRequest } from '../model/approval-request';
import { wording } from '../model/approval-wording';

/** The agent asked to erase something: one dialog says what and where, and nothing runs until the person allows it. Always mounted, so it shows on any screen. */
export function AgentApproval() {
  const [queue, setQueue] = useState<Request[]>([]);
  const [problem, setProblem] = useState('');
  const [answering, setAnswering] = useState(false);
  useRunner('device.confirmation', payload => {
    if (!isRequest(payload)) return;
    const request = payload;
    setQueue(current => current.some(item => item.id === request.id) ? current : [...current, request]);
  });
  const request = queue[0];

  async function answer(allow: boolean) {
    if (!request || answering) return;
    setAnswering(true);
    try { await invoke('device.approve', { ...(request.sessionId ? { sessionId: request.sessionId } : {}), id: request.id, allow }); setProblem(''); setQueue(current => current.slice(1)); }
    catch (error) {
      if (allow) setProblem(explain(error));
      else setQueue(current => current.slice(1));
    }
    finally { setAnswering(false); }
  }
  const [title, body, ifCancelled] = request ? wording(request) : ['', '', ''];
  return <ConfirmDialog open={!!request} title={title} confirmLabel="Permitir" onCancel={() => { void answer(false); }} onConfirm={() => { void answer(true); }}>
    <p>{body}</p>
    <p className="hint">{ifCancelled}</p>
    {problem && <p role="alert">{problem}</p>}
  </ConfirmDialog>;
}
