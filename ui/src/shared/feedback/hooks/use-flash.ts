import { useEffect } from 'react';
import { failure } from '../constants/busy.constants.ts';

/** A success message is a quiet confirmation: it clears itself after 2,5 s. Failures and warnings stay until the next action. */
export function useFlash(message: string, setMessage: (value: string) => void) {
  useEffect(() => {
    if (!message || failure.test(message)) return;
    const timer = setTimeout(() => setMessage(''), 2500);
    return () => clearTimeout(timer);
  }, [message, setMessage]);
}
