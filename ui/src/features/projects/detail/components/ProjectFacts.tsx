import { pathName } from '../../../../../../src/shared/domain/values/text/path-name.mjs';
import { invoke } from '../../../../shared/runner/model/runner';
import { useState } from 'react';
import { Hint } from '../../../../shared/text/components/Hint';
import { explain } from '../../../../shared/runner/model/runner-error';
import { hostPlatforms, platformLabels } from '../../../../shared/platforms/model/platform-labels';
import type { Overview } from '../types/project-sections.types';

export function ProjectFacts({ project, platforms, environments = [], onHowTo }: { project: Overview; platforms: string[]; environments?: { id: string; label: string }[]; onHowTo?: () => void }) {
  const [failure, setFailure] = useState('');
  async function reveal() {
    setFailure('');
    try { await invoke('files.reveal', { path: project.checkoutPath }); }
    catch (error) { setFailure(explain(error)); }
  }
  return <dl className="facts">
    {platforms.length > 0 && <><dt>Roda em</dt>
    <dd>{hostPlatforms(Object.fromEntries(platforms.map(name => [name, {}]))).map(name => <span className="badge" key={name}>{platformLabels[name] ?? name}</span>)}</dd></>}
    {environments.length > 0 && <><dt>Ambientes</dt>
    <dd>{environments.map(item => <span className="badge" key={item.id}>{item.label}</span>)}
      {onHowTo && <button type="button" className="link" onClick={onHowTo}>Como configurar</button>}</dd></>}
    <dt>Pasta</dt>
    <dd><strong className="folder-name">{pathName(project.checkoutPath)}</strong><Hint text={project.checkoutPath} label="a pasta do projeto" />
      <button type="button" className="link" onClick={() => { void reveal(); }}>Mostrar na pasta</button>{failure && <span role="alert">{failure}</span>}</dd>
  </dl>;
}
