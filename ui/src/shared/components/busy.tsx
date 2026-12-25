import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { LoaderCircle } from 'lucide-react';

/** One action at a time: while it runs the button is disabled (no double click) and shows a spinner with a verb. */
export function useBusy() {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const run = useCallback(async (task: () => Promise<unknown>) => {
    if (running.current) return;
    running.current = true; setBusy(true);
    try { await task(); } finally { running.current = false; setBusy(false); }
  }, []);
  return { busy, run };
}

export function BusyText({ busy, idle, working }: { busy: boolean; idle: string; working: string }): ReactNode {
  return busy ? <><LoaderCircle size={16} className="spin" aria-hidden="true" />{working}</> : idle;
}

const failure = /^(Não foi possível|Nenhum|Comando inválido|Perfil inválido)/;
/** A success message is a quiet confirmation: it clears itself after 2,5 s. Failures and warnings stay until the next action. */
export function useFlash(message: string, setMessage: (value: string) => void) {
  useEffect(() => {
    if (!message || failure.test(message)) return;
    const timer = setTimeout(() => setMessage(''), 2500);
    return () => clearTimeout(timer);
  }, [message, setMessage]);
}
