import { Skeleton } from '../../../../shared/feedback/components/Skeleton';
import type { Variable } from '../../configuration/types/contract-model.types';
import { useStoredValues } from '../hooks/use-stored-values';
import { useValuesFile } from '../hooks/use-values-file';
import type { ValuesPlace } from '../types/project-values.types';
import { ValuesFileButtons } from './ValuesFileButtons';
import { ValuesOutcome } from './ValuesOutcome';
import { VariableRow } from './VariableRow';

/** The variables the version's file lists for one environment (already limited to where their scope applies); the values live in the Runner vault, never in the file. */
export function ProjectValues({ repositoryId, selection, variables, stage, focusKey }: ValuesPlace & { variables: Variable[]; focusKey?: string }) {
  const scope = `${repositoryId}/${stage}`;
  const { filled, unreadable, failure, check } = useStoredValues(scope);
  const file = useValuesFile({ repositoryId, stage, selection }, check);
  const saved = () => { file.forgetFailure(); void check(); };
  const problem = file.outcome.failure || failure;
  return <div className="block">
    <div className="section-head values-head">
      <p className="hint">Os valores chegam aos scripts do projeto como variáveis de ambiente, como os segredos de um CI, e cada script lê do jeito da sua linguagem: process.env no Node, $NOME no shell, System.getenv no Gradle. Campos vazios não são enviados.</p>
      {variables.length > 0 && <ValuesFileButtons importing={file.importing} exporting={file.exporting} canExport={Boolean(filled?.size) || unreadable} onImport={file.importFile} onExport={file.exportFile} />}
    </div>
    <ValuesOutcome outcome={file.outcome} />
    {filled === null ? <Skeleton label="Verificando as variáveis…" />
      : variables.length === 0 ? <p className="hint">Este ambiente não usa variáveis.</p>
      : <ul className="rows" aria-label="Variáveis">{variables.map(variable => <VariableRow key={variable.name} variable={variable} scope={scope} filled={unreadable ? null : filled.has(variable.name)} open={variable.name === focusKey} onSaved={saved} />)}</ul>}
    {problem && <p role="alert">{problem}</p>}
  </div>;
}
