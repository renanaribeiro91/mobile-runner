import { Hint } from '../../../../shared/text/components/hint';
import { findCommit } from '../model/git-refs';
import { RefPicker } from './ref-picker';
import type { ProjectOptions } from '../../project/hooks/use-project-options';
import type { SessionChoice } from '../../choice/hooks/use-session-choice';

/** Which branch or tag, environment and variant: only what the version leaves to choose is asked. */
export function VersionFields({ choice: { selection, changeField }, version: { options, refs, change, hasRef, validRef, stageName, variantName }, stageShown, configured }: { choice: SessionChoice; version: ProjectOptions; stageShown: boolean; configured: boolean }) {
  return <>
    {hasRef && <div className="field"><label htmlFor="new-session-ref">Branch ou tag</label>
      <RefPicker id="new-session-ref" key={selection.repositoryId} branches={refs?.branches ?? []} tags={refs?.tags ?? []} value={selection.ref}
        onChange={value => changeField('ref', value)} findCommit={sha => findCommit(selection.repositoryId, sha)} />
      {!validRef && <p role="alert">Escolha uma branch ou tag da lista.</p>}</div>}
    {change && <p className="last-change">{change}</p>}
    {configured && (stageShown || options.variants.length > 0) && <div className="fields">
    {stageShown && <div className="field"><label htmlFor="new-session-stage">Ambiente</label>
      <select id="new-session-stage" value={selection.stage} onChange={event => changeField('stage', event.target.value)}>
        {!selection.stage && <option value="">Escolha um ambiente</option>}
        {options.stages.map(stage => <option key={stage} value={stage}>{stageName(stage)}</option>)}
      </select></div>}
    {options.variants.length > 0 && <div className="field"><span className="label-row"><label htmlFor="new-session-variant">Variante</label>
      <Hint label="Variante" text="Versão do app a gerar, como a marca ou o público." /></span>
      <select id="new-session-variant" value={selection.variant} onChange={event => changeField('variant', event.target.value)}>
        {options.variants.map(variant => <option key={variant} value={variant}>{variantName(variant)}</option>)}
      </select></div>}
    </div>}
  </>;
}
