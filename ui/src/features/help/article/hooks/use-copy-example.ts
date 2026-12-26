import { useState } from 'react';
import { messageFor } from '../../../../shared/runner/model/runner-error';
import type { CopyResult } from '../types/help-article.types';

/** Copies an example of the guide being read; the answer belongs to that guide, so another one starts without it. */
export function useCopyExample(file: string) {
  const [result, setResult] = useState<CopyResult & { file: string } | null>(null);
  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); setResult({ file, copied: true, text: 'Exemplo copiado.' }); }
    catch { setResult({ file, copied: false, text: `${messageFor('CORE_FAILURE')} Selecione o texto e copie manualmente.` }); }
  }
  return { result: result?.file === file ? result : null, copy };
}
