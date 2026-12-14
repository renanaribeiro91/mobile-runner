import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { messageFor } from '../runner-error';

// Keeps the last two folders readable; the start is truncated by CSS and the full path stays in the tooltip.
const split = (path: string) => {
  const parts = path.split('/');
  return parts.length <= 3 ? ['', path] : [parts.slice(0, -2).join('/'), `/${parts.slice(-2).join('/')}`];
};

export function ShortPath({ path }: { path: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [head, tail] = split(path);
  async function copy() {
    try { await navigator.clipboard.writeText(path); setState('copied'); }
    catch { setState('failed'); }
  }
  return <div className="short-path">
    <span className="path-text" title={path}><span>{head}</span><span>{tail}</span></span>
    <button type="button" className="ghost" onClick={() => { void copy(); }} aria-label="Copiar caminho completo">
      {state === 'copied' ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}Copiar</button>
    <span role="status" className="sr-only">{state === 'copied' ? 'Caminho copiado.' : ''}</span>
    {state === 'failed' && <span role="alert">{messageFor('CORE_FAILURE')} Selecione o caminho manualmente.</span>}
  </div>;
}

/** Project folder lives under "Detalhes": never in the main flow. */
export function ProjectDetails({ path }: { path: string }) {
  return <details className="project-meta"><summary>Detalhes do projeto</summary><p className="hint">Pasta do projeto neste computador</p><ShortPath path={path} /></details>;
}
