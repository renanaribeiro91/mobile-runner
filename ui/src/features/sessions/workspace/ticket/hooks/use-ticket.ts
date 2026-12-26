import { useState } from 'react';
import { invoke } from '../../../../../shared/runner/model/runner';
import { explain } from '../../../../../shared/runner/model/runner-error';
import type { Ticket } from '../types/use-ticket.types';

/** Gathers what the session saved into one folder and copies the text of the ticket. */
export function useTicket(sessionId: string) {
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  async function gather() {
    if (busy) return;
    setBusy(true); setFailure(''); setTicket(null);
    try {
      const { dir, ticket: text, attach, internal } = await invoke('session.evidence', { sessionId }) as { dir: string; ticket: string; attach: string[]; internal: string[] };
      const copied = await navigator.clipboard.writeText(text).then(() => true, () => false);
      setTicket({ folder: dir, file: `${dir}/ticket.md`, attach, internal, copied });
    } catch (error) { setFailure(explain(error)); }
    finally { setBusy(false); }
  }
  return { ticket, busy, failure, gather, close: () => { setTicket(null); setFailure(''); } };
}
