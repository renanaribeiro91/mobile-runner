import type { ReactNode } from 'react';
import { messageFor } from '../../../shared/runner/runner-error';
import { CheckRow } from '../../../shared/components/check-row';
import { InstallTool, type Installer } from '../../requirements/components/install-tool';
import { LongText } from '../../../shared/components/long-text';
import { PlanAction, planActionsOf } from '../../requirements/components/plan-action';
import { useCatalog } from '../../requirements/components/prerequisites';
import { checkOf, installTarget, opensSettings, type Check } from '../model/plan-report';
import type { Preflight } from '../model/session-choice.types';

type Props = { preflight: Preflight; installer?: Installer; onFixed: () => void; onStartProject: (id: string) => void; onSettings?: () => void };

/** What the plan found: what is missing, each with its way out, and what is already fine, folded. */
export function PlanResults({ preflight, installer, onFixed, onStartProject, onSettings }: Props) {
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
    {open.length > 0 && <ul className="checks" aria-label="Verificações">{open.map(row)}</ul>}
    {done.length > 0 && preflight.status !== 'READY' && <details className="ok-checks"><summary>{done.length === 1 ? '1 verificação ok' : `${done.length} verificações ok`}</summary>
      <ul className="checks" aria-label="Verificações ok">{done.map(row)}</ul></details>}
  </div>;
}
