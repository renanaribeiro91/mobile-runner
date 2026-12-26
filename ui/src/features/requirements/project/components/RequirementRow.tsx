import { CheckRow } from '../../../../shared/text/components/check-row';
import { messageFor } from '../../../../shared/runner/model/runner-error';
import type { Installer } from '../../tools/types/install-tool.types';
import type { PrerequisiteLink } from '../../tools/types/prerequisites.types';
import { internalCode } from '../constants/project-requirements.constants.ts';
import type { Row } from '../types/project-requirements.types';
import { InstallTool } from '../../tools/components/install-tool';

const stateLabels = { ok: 'Pronto', warn: 'Atenção', missing: 'Falta' } as const;

/** One check of the verification: what it is, what was found and the way to fix it. `item` is the catalog entry of a check that is not ready. */
export function RequirementRow({ row, item, installer }: { row: Row; item: PrerequisiteLink | null; installer: Installer }) {
  return <CheckRow state={row.status} label={stateLabels[row.status]} title={row.title}>
    {row.what && <span>{row.what}</span>}
    {row.detail && <span>{internalCode.test(row.detail) ? messageFor('CORE_FAILURE') : row.detail}</span>}
    {item?.instructions.map(instruction => <span key={instruction}>{instruction}</span>)}
    {(row.action || row.target || item?.url) && <span className="inline">{row.action}{row.target && <InstallTool target={row.target} installer={installer} help={item?.url} />}{!row.target && item?.url && <a href={item.url} target="_blank" rel="noreferrer">Abrir instruções de instalação</a>}</span>}
  </CheckRow>;
}
