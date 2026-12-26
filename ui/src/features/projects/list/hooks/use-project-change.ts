import { useState } from 'react';
import { useFlash } from '../../../../shared/feedback/hooks/use-flash';
import { explain } from '../../../../shared/runner/model/runner-error';

/** Adding or removing a project, and what is said after it. */
export function useProjectChange() {
  const [done, setDone] = useState('');
  const [failure, setFailure] = useState('');
  useFlash(done, setDone);
  const fail = (error: unknown) => setFailure(explain(error));
  async function change(work: () => Promise<unknown>, message: string) {
    setFailure('');
    try { await work(); setDone(message); } catch (error) { fail(error); }
  }
  return { done, failure, change, fail };
}
