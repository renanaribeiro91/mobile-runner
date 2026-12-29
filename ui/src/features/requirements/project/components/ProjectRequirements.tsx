import { Hint } from '../../../../shared/text/components/Hint';
import { hostIsMac, platformLabels } from '../../../../shared/platforms/model/platform-labels';
import { stageLabel } from '../../../../shared/stages/model/stages';
import type { Cells } from '../../../../shared/stages/types/stages.types';
import { useRequirementsPlan } from '../hooks/use-requirements-plan';
import type { Installer } from '../../tools/types/install-tool.types';
import type { RequirementsFocus } from '../../tools/types/prerequisites.types';
import type { Repository, Row, ConfigureTarget } from '../types/project-requirements.types';
import { requirementsTarget } from '../model/requirements-target';
import { ConfigureActions } from '../../plan/components/ConfigureActions';
import { noticesOf } from '../../plan/model/version-notices';
import { planRows } from '../../plan/model/plan-rows';
import { RowFixButton } from '../../plan/components/RowFixButton';
import { VersionNotices } from '../../plan/components/VersionNotices';
import { useCatalog } from '../../tools/hooks/use-catalog';
import { RequirementRow } from './RequirementRow';
import { useFocusedHeading } from '../hooks/use-focused-heading';
import { summaryOf } from '../model/requirements-summary';

export function ProjectRequirements({ focus, installer, onConfigure, onOpenSettings, onHowTo, repository, availability, selection }: {
  availability?: Cells; selection: { sourceMode: 'local' | 'ref'; ref?: string }; installer: Installer; focus: RequirementsFocus | null; onConfigure: (target: ConfigureTarget) => void; onOpenSettings: () => void; onHowTo?: () => void; repository: Repository;
}) {
  const catalog = useCatalog();
  const chosen = focus?.repositoryId === repository.id ? focus : null;
  const { stage, platform, variant, nothingRuns } = requirementsTarget(repository, chosen, availability);
  const heading = useFocusedHeading(focus, chosen);
  const { items, failure, verify } = useRequirementsPlan({ repositoryId: repository.id, stage, platform, variant, selection }, { skip: nothingRuns, focus });
  const link = (code?: string | null) => (code && catalog.get(code)) || null;
  const rows = items && planRows(items, link);
  const actions = { onConfigure, onOpenSettings, onHowTo, onVerifyAgain: () => { void verify(true); } };
  const unverified = items?.filter(item => item.status === 'pending').length ?? 0;

  const pending = rows?.filter(row => row.status !== 'ok') ?? [], completed = rows?.filter(row => row.status === 'ok' && !row.quiet) ?? [];
  const notices = noticesOf(items ?? []), warned = notices.filter(notice => notice.severity === 'warn').length;
  const summary = summaryOf(failure, rows, pending, unverified, warned);
  const tone = failure ? 'blocked' : rows === null || unverified || (warned && !pending.length) ? 'warn' : pending.length === 0 ? 'ok' : pending.some(row => row.status === 'missing') ? 'blocked' : 'warn';
  const renderRow = (row: Row) => <RequirementRow key={row.key} row={row} item={row.status !== 'ok' ? link(row.code) : null} installer={installer}
    action={row.fix && <RowFixButton fix={row.fix} stage={stage} actions={actions} />} />;
  if (nothingRuns) return <section aria-labelledby="project-requirements-title" className="requirements">
    <h2 id="project-requirements-title" ref={heading} tabIndex={-1} className="sr-only">Como rodar</h2>
    <div className="notice" role="status"><span>O arquivo do projeto nesta versão ainda não configura nenhuma plataforma ({hostIsMac ? 'Navegador, Android ou iPhone' : 'Navegador ou Android'}) em nenhum ambiente.</span>
      <ConfigureActions onConfigure={onConfigure} onHowTo={onHowTo} /></div>
  </section>;
  return <section aria-labelledby="project-requirements-title" className="requirements">
    <h2 id="project-requirements-title" ref={heading} tabIndex={-1}><span className="state" data-state={tone}>{summary}</span></h2>
    <p className="hint">Para {stageLabel(repository.manifest.stages, stage)} no {platformLabels[platform] ?? platform}<Hint text="Esta verificação vale para o ambiente e a plataforma mostrados. Para outra combinação, use Nova sessão." label="esta verificação" /></p>
    {failure && <div role="alert" className="notice"><span>{failure}</span><button type="button" onClick={() => { void verify(true); }}>Tentar de novo</button></div>}
    <div aria-live="polite">{pending.length > 0 && <ul className="checks">{pending.map(renderRow)}</ul>}</div>
    <VersionNotices notices={notices} />
    {completed.length > 0 && <details><summary>Itens verificados ({completed.length})</summary><ul className="checks">{completed.map(renderRow)}</ul></details>}
  </section>;
}
