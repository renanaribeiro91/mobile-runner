import type { ReactNode } from 'react';
import { messageFor } from '../../../../shared/runner/model/runner-error';
import { CheckRow } from '../../../../shared/text/components/CheckRow';
import { InstallTool } from '../../../requirements/tools/components/InstallTool';
import { LongText } from '../../../../shared/text/components/LongText';
import { PlanAction } from '../../../requirements/plan/components/PlanAction';
import { VersionNotices } from '../../../requirements/plan/components/VersionNotices';
import { planActionsOf } from '../../../requirements/plan/model/plan-actions';
import { useCatalog } from '../../../requirements/tools/hooks/use-catalog';
import { checkOf, installTarget, opensSettings } from '../model/plan-report';
import type { Check } from '../types/plan-report.types';
import type { Props } from '../types/plan-results.types';

/** What the plan found: what is missing, each with its way out, and what is already fine, folded. */
export function PlanResults({ preflight, notices, installer, onFixed, onStartProject, onSettings }: Props) {
  const catalog = useCatalog();
  const checks = preflight.items.map(checkOf).filter(check => check.state !== 'pending');
  const fine = (check: Check) => check.state === 'ok' || check.state === 'ready';
  const done = checks.filter(check => fine(check) && !check.quiet);
  const open = checks.filter(check => !fine(check));
  const missing = open.filter(check => check.status === 'Falta').length;
  const settingsAt = open.find(check => opensSettings(check.code) && !planActionsOf(check.item).length && !(installer && installTarget(check.item, catalog)))?.index;

  function actionOf({ item, index, status }: Check): ReactNode {
    if (status === 'Pronto') return null;
    const fixes = planActionsOf(item);
    if (fixes.length) return fixes.map(fix => <PlanAction key={fix.label} action={fix} onDone={() => { if (fix.kind !== 'start-project') onFixed(); }} onStartProject={onStartProject} />);
    const target = installer ? installTarget(item, catalog) : null;
    if (target && installer) return <InstallTool target={target} installer={installer} />;
    return index === settingsAt ? <button type="button" onClick={() => onSettings?.()}>Abrir Ajustes</button> : null;
  }
  const row = (check: Check) => <CheckRow key={`${check.index}-${check.code}`} state={check.state === 'ready' ? 'ok' : check.state} label={check.status} title={check.title || 'Verificação do projeto'} action={actionOf(check)}>
    {check.what && <span><LongText text={check.what} /></span>}{check.explanation && <span><LongText text={check.explanation} /></span>}</CheckRow>;

  return <div className="results" aria-live="polite" aria-atomic="true">
    {preflight.status === 'ERROR' && <p role="alert"><LongText text={preflight.message ?? messageFor('CORE_FAILURE')} /></p>}
    {(preflight.status === 'BLOCKED' || preflight.status === 'INCOMPLETE') && missing > 0 && <p className="summary">{missing === 1 ? 'Falta 1 item' : `Faltam ${missing} itens`}</p>}
    <VersionNotices notices={notices} />
    {open.length > 0 && <ul className="checks" aria-label="Verificações">{open.map(row)}</ul>}
    {done.length > 0 && preflight.status !== 'READY' && <details className="ok-checks"><summary>{done.length === 1 ? '1 verificação ok' : `${done.length} verificações ok`}</summary>
      <ul className="checks" aria-label="Verificações ok">{done.map(row)}</ul></details>}
  </div>;
}
