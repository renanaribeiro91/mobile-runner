import type { FileOutcome } from '../types/project-values.types';

/** What the last import or export did, and what in the file the project does not ask for. */
export function ValuesOutcome({ outcome: { text, undeclared } }: { outcome: FileOutcome }) {
  return <>
    {text && <p role="status" className="notice" data-tone="ok">{text}</p>}
    {undeclared.length > 0 && <p role="status" className="notice" data-tone="warn">{undeclared.length === 1 ? 'Não chega ao projeto, porque ele não declara' : 'Não chegam ao projeto, porque ele não declara'}: {undeclared.join(', ')}. Se o projeto usa, declare em variables, na aba Configuração.</p>}
  </>;
}
