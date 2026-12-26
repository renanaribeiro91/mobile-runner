import { Field } from '../../../values/field/components/Field';

export const RequestHeaders = ({ headers, onFail }: { headers: Record<string, string>; onFail: () => void }) => Object.keys(headers).length
  ? <dl className="log-fields request-headers">{Object.entries(headers).map(([name, value]) => <Field key={name} label={name} value={value} onFail={onFail} />)}</dl>
  : <p className="hint">Sem cabeçalhos.</p>;
