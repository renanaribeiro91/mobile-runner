import { AppWindow } from 'lucide-react';
import { platformIcons } from '../../../shared/components/icons';
import { hostIsMac, platformLabels, platformsForHost } from '../../../shared/model/platform-labels';
import type { RequirementsFocus } from '../../requirements/components/prerequisites';
import { Skeleton } from '../../../shared/components/skeleton';
import { MissingPlatforms } from './MissingPlatforms';
import { Segmented } from './Segmented';
import type { Repository } from '../model/session-choice.types';
import type { ProjectOptions } from '../hooks/use-project-options';
import type { SessionChoice } from '../hooks/use-session-choice';

const GUIDE = 'arquivo-do-projeto.md';
type Props = { projects: { repositories: Repository[]; failure: string; loading: boolean }; choice: SessionChoice; version: ProjectOptions; onRequirements?: (focus: RequirementsFocus) => void; onOpenGuide?: (file: string) => void };

/** Which project and on which platform, with the way out when the version chosen configures none. */
export function ProjectChoice({ projects: { repositories, failure, loading }, choice: { selection, changeField, changeProject }, version, onRequirements, onOpenGuide }: Props) {
  const { cell, options, unreadable } = version;
  const platforms = platformsForHost(options.platforms).map(platform => ({ platform, name: platformLabels[platform] ?? platform, ...cell(platform) }));
  const openConfiguration = onRequirements && (() => onRequirements({ kind: 'project', repositoryId: selection.repositoryId, stage: selection.stage, tab: 'config' }));
  const openGuide = onOpenGuide && (() => onOpenGuide(GUIDE));
  return <div className="ns-section">
    <h3 className="ns-title">Projeto</h3>
    {(repositories.length > 0 || Boolean(failure)) && <div className="field field-wide"><label htmlFor="new-session-repository" className="sr-only">Projeto</label>
      <select id="new-session-repository" value={selection.repositoryId} disabled={loading}
        onChange={event => changeProject(repositories.find(repo => repo.id === event.target.value))}>
        <option value="">Selecione um projeto</option>
        {repositories.map(repo => <option key={repo.id} value={repo.id}>{repo.manifest.displayName}</option>)}
      </select>
    </div>}
    {version.selected && version.loading && version.slow && <Skeleton label="Carregando as opções desta versão…" rows={3} />}
    {version.selected && !version.loading && <>
      {!version.noConfiguration && <Segmented name="new-session-platform" label="Plataforma" value={selection.platform} onChange={value => changeField('platform', value)}
        options={platforms.map(({ platform, name, available, reason }) => ({ value: platform, label: name, icon: platformIcons[platform] ?? AppWindow, disabled: !available, reason }))} />}
      {unreadable && <div className="notice" data-tone="warn" role="status">A configuração desta versão não pôde ser lida: {unreadable.replace(/\.?$/, '.')} Aparece o que o cadastro conhecia; corrija o arquivo em Projetos.
        {openConfiguration && <> <button type="button" className="link" onClick={openConfiguration}>Abrir configuração</button></>}</div>}
      {version.noConfiguration ? <p className="hint">Esta branch não tem configuração.{openConfiguration && <> <button type="button" className="link" onClick={openConfiguration}>Criar configuração</button></>}{openGuide && <> <button type="button" className="link" onClick={openGuide}>Como configurar</button></>}</p>
        : <MissingPlatforms items={platforms.filter(item => !item.available)} iosNeedsMac={options.platforms.includes('ios') && !hostIsMac} onHowTo={openGuide} />}
    </>}
  </div>;
}
