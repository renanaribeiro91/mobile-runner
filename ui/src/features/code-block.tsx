import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { messageFor } from '../runner-error';

/** Readable code with a title bar and a Copy button; the copy result is announced and shown on the button. */
export function CodeBlock({ title, text, label }: { title: string; text: string; label: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  async function copy() {
    try { await navigator.clipboard.writeText(text); setState('copied'); }
    catch { setState('failed'); }
  }
  return <div className="codeblock">
    <div className="codeblock-bar"><span>{title}</span>
      <button type="button" className="ghost" onClick={() => { void copy(); }} aria-label={label}>
        {state === 'copied' ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}{state === 'copied' ? 'Copiado' : 'Copiar'}</button></div>
    {/* biome-ignore lint/a11y/noNoninteractiveTabindex: região rolável: precisa de foco para rolar pelo teclado. */}
    {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: o nome do trecho é lido ao focar a região rolável. */}
    <pre tabIndex={0} aria-label={`Conteúdo de ${title}`}><code>{text}</code></pre>
    <span className="sr-only" role="status">{state === 'copied' ? 'Conteúdo copiado.' : ''}</span>
    {state === 'failed' && <p role="alert">{messageFor('CORE_FAILURE')} Selecione o texto e copie manualmente.</p>}
  </div>;
}
