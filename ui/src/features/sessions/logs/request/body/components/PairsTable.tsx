import { Field } from '../../../values/field/components/Field';

/** Name and value rows, decoded: a query string or a form body as a table. */
export function PairsTable({ rows, onFail }: { rows: [string, string][]; onFail: () => void }) {
  return <dl className="log-fields request-pairs" data-testid="pairs-table">
    {rows.slice(0, 500).map(([name, value], at) => <Field key={`${name}-${at}`} label={name} value={value} onFail={onFail} />)}
    {rows.length > 500 && <p className="hint">Mostrando 500 de {rows.length}.</p>}
  </dl>;
}
