import type { LogDetail } from '../../tree/types/value-tree.types';
import { fileOf } from '../model/frame-file';

export function StackTrace({ detail }: { detail: LogDetail }) {
  const frames = detail.stack ?? [];
  if (!frames.length && !detail.url) return null;
  return <details className="stack-trace">
    <summary>{frames.length ? 'Pilha de chamadas' : 'Origem'}{detail.url ? ` · ${detail.url}${detail.line ? `:${detail.line}` : ''}` : ''}</summary>
    {frames.length > 0 && <ol>{frames.map((frame, at) => <li key={at}>{frame.function || '(anônima)'} <span className="tree-atom frame-at" title={`${frame.url}:${frame.line}:${frame.column}`}>{fileOf(frame.url)}:{frame.line}</span></li>)}</ol>}
  </details>;
}
