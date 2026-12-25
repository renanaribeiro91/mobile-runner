import { invoke } from '../../../shared/runner/runner';
import { useState } from 'react';
import { Hint } from '../../../shared/components/hint';
import { explain } from '../../../shared/runner/runner-error';
import { hostPlatforms, platformLabels } from '../../../shared/model/platform-labels';
import type { StageMap } from '../../../shared/model/stages';

type Overview = { id: string; checkoutPath: string; manifest: { displayName: string; stages: StageMap; platforms: Record<string, object | null> } };

const folderName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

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
    <dd><strong className="folder-name">{folderName(project.checkoutPath)}</strong><Hint text={project.checkoutPath} label="a pasta do projeto" />
      <button type="button" className="link" onClick={() => { void reveal(); }}>Mostrar na pasta</button>{failure && <span role="alert">{failure}</span>}</dd>
  </dl>;
}

export function EnvironmentPicker({ options, stage, onChange }: { options: { id: string; label: string }[]; stage: string; onChange: (stage: string) => void }) {
  return <div className="field env-picker"><label htmlFor="stage">Ambiente</label>
    <select id="stage" value={stage} onChange={event => onChange(event.target.value)}>
      {!stage && <option value="">Escolha um ambiente</option>}{options.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}</select></div>;
}
