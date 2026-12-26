import { variablesIn } from '../../configuration/model/contract-model';
import type { Contract } from '../../configuration/types/contract-model.types';
import { ProjectValues } from '../../values/components/ProjectValues';
import type { Environment } from '../types/project-detail.types';
import type { Selection } from '../types/use-project-version.types';
import { EnvironmentPicker } from './EnvironmentPicker';

/** The values of the variables the version declares, one environment at a time. */
export function ProjectVariables({ repositoryId, contract, selection, environments, stage, focusKey, onStage }: { repositoryId: string; contract: Contract | null; selection: Selection | null; environments: Environment[]; stage: string; focusKey?: string; onStage: (stage: string) => void }) {
  if (!contract || !selection) return <p className="hint">Esta versão não tem o arquivo do projeto. Crie a configuração na aba Configuração.</p>;
  if (!contract.variables?.length) return <p className="hint">Este projeto não declara variáveis. Para o projeto receber uma, declare o nome em variables, na aba Configuração.</p>;
  return <section className="config-values" aria-label="Valores das variáveis">
    <EnvironmentPicker options={environments} stage={stage} onChange={onStage} />
    {stage && <ProjectValues key={`${repositoryId}/${stage}`} repositoryId={repositoryId} selection={selection} variables={variablesIn(contract, stage)} stage={stage} focusKey={focusKey} />}</section>;
}
