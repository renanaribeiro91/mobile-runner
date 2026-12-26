import { messageFor } from '../../../../shared/runner/model/runner-error';
import { internalCode } from '../../project/constants/project-requirements.constants.ts';
import type { PlanItem, Row, RowFix } from '../../project/types/project-requirements.types';
import type { PrerequisiteLink } from '../../tools/types/prerequisites.types';
import { targetFor } from '../../tools/model/install-target';
import { catalogCodeOf } from '../../tools/model/prerequisite-catalog';
import { checkTitles } from '../../tools/constants/plan-checks.constants';
import { machineChecks } from '../constants/plan-rows.constants';

const statusOf = (value: string): Row['status'] => value === 'ok' ? 'ok' : value === 'warn' || value === 'pending' ? 'warn' : 'missing';

/** What solves the item from this screen. A ready item has nothing to do: its button would only repeat the tabs above. */
function fixOf(item: PlanItem, settings: boolean): RowFix | undefined {
  if (item.status === 'ok') return undefined;
  if (item.code === 'JAVA_SLOW') return 'verify';
  if (item.code === 'PROJECT_PLATFORM_NOT_CONFIGURED') return 'configure';
  if (settings) return 'settings';
  if (item.id === 'config') return 'values';
  if (item.id === 'stage') return 'config';
  return undefined;
}

/** The lines of the screen for what the plan answered. */
export function planRows(items: PlanItem[], link: (code?: string | null) => PrerequisiteLink | null): Row[] {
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
      fix: fixOf(item, settings) };
  });
}
