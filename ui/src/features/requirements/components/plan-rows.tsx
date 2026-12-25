import { Settings } from 'lucide-react';
import { messageFor } from '../../../shared/runner/runner-error';
import { internalCode } from '../model/project-requirements.constants.ts';
import type { Row, PlanItem, Target, ConfigureTarget } from '../model/project-requirements.types';
import type { PrerequisiteLink } from '../model/prerequisites.types';
import { targetFor } from './install-tool';
import { catalogCodeOf, checkTitles } from './prerequisites';

// Machine-wide checks (tools, package server, disk) live once, in Ajustes; this page only points there.
const machineChecks = new Set(['registry', 'disk', 'toolchain']);
const statusOf = (value: string): Row['status'] => value === 'ok' ? 'ok' : value === 'warn' || value === 'pending' ? 'warn' : 'missing';
const targetLabels: Record<Target, string> = { config: 'Abrir configuração', values: 'Configurar variáveis' };

export type RowActions = { onConfigure: (target: ConfigureTarget) => void; onOpenSettings: () => void; onHowTo?: () => void; onVerifyAgain: () => void };

/** "Abrir configuração" and, when there is a guide for it, "Como configurar". */
export function ConfigureActions({ onConfigure, onHowTo }: Pick<RowActions, 'onConfigure' | 'onHowTo'>) {
  return <><button type="button" onClick={() => onConfigure({ tab: 'config' })}>{targetLabels.config}</button>{onHowTo && <button type="button" className="link" onClick={onHowTo}>Como configurar</button>}</>;
}

// A ready item has nothing to do: its button would only repeat the tabs above.
function actionOf(item: PlanItem, stage: string, settings: boolean, { onConfigure, onOpenSettings, onHowTo, onVerifyAgain }: RowActions) {
  if (item.status === 'ok') return undefined;
  if (item.code === 'JAVA_SLOW') return <button type="button" onClick={onVerifyAgain}>Verificar de novo</button>;
  if (item.code === 'PROJECT_PLATFORM_NOT_CONFIGURED') return <ConfigureActions onConfigure={onConfigure} onHowTo={onHowTo} />;
  if (settings) return <button type="button" onClick={onOpenSettings}><Settings size={16} aria-hidden="true" />Abrir Ajustes</button>;
  if (item.id === 'config') return <button type="button" onClick={() => onConfigure({ tab: 'values', stage })}>{targetLabels.values}</button>;
  if (item.id === 'stage') return <button type="button" onClick={() => onConfigure({ tab: 'config' })}>{targetLabels.config}</button>;
  return undefined;
}

/** The lines of the screen for what the plan answered. */
export function planRows(items: PlanItem[], stage: string, link: (code?: string | null) => PrerequisiteLink | null, actions: RowActions): Row[] {
  // The Ajustes button shows once, on the first item whose fix lives there; a registry that does not answer needs the network, not Ajustes.
  let settingsShown = false;
  const installIdOf = (item: PlanItem) => item.action?.kind === 'install-tool' ? item.action.installId : link(catalogCodeOf(item))?.installId;
  // With Java missing too, the SDK and emulator installs bring it first.
  const jdkMissing = items.some(item => item.status !== 'ok' && installIdOf(item) === 'jdk');
  return items.filter(item => item.status !== 'pending' && !(machineChecks.has(item.id) && item.status === 'ok')).map(item => {
    const coded = internalCode.test(item.message ?? '');
    const inSettings = item.status !== 'ok' && machineChecks.has(item.id) && !(item.id === 'registry' && item.code !== 'REGISTRY_AUTH_MISSING');
    const settings = inSettings && !settingsShown;
    if (settings) settingsShown = true;
    return { key: `plan-${item.id}`, title: item.code === 'PROJECT_PLATFORM_NOT_CONFIGURED' ? 'Configuração do projeto' : checkTitles[item.id] ?? 'Verificação do projeto', what: item.what, quiet: item.quiet, status: statusOf(item.status), detail: coded ? messageFor(item.code ?? 'CORE_FAILURE') : item.message ?? '',
      code: catalogCodeOf(item),
      target: item.action?.kind === 'install-tool' && item.status !== 'ok' ? targetFor(item.action.installId, item.action.version ?? item.version, jdkMissing) : machineChecks.has(item.id) ? null : targetFor(link(catalogCodeOf(item))?.installId, item.version, jdkMissing),
      action: actionOf(item, stage, settings, actions) };
  });
}
