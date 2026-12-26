import { installCodeParts, kindLabel, sessionCodeParts } from '../../../../../../../src/contexts/projects/domain/version/version-label.mjs';
import { installStatus } from '../../../../installs/model/install-status';
import { isActive, type InstallOperation } from '../../../../../../../src/contexts/installs/domain/install-operation.mjs';
import { stageLabel } from '../../../../../shared/stages/model/stages';
import { platformName } from '../../../workspace/facts/model/fact-text';
import type { RowView } from '../../../workspace/facts/types/session-facts.types';
import type { Session } from '../../../shared/state/types/session.types';
import { statusOf, terminalStates } from '../../../shared/state/model/status';
import type { Names } from '../types/session-rows.types';

export const stageOf = (session: Session, { stagesOf }: Names) => session.stage ? session.stageName ?? stageLabel(stagesOf(session.repositoryId), session.stage) : '';
const linkOrigin = (link: NonNullable<Session['links']>[number]) => link.source === 'published' ? 'publicado' : link.sourceMode === 'ref' && link.ref ? link.ref : 'local';
const relationOf = (session: Session, { nameOf }: Names) => [
  session.links?.length ? `Ligado a ${session.links.map(link => `${nameOf(link.repositoryId)} (${linkOrigin(link)})`).join(', ')}` : '',
  session.usedBy?.length ? `Usado por ${session.usedBy.map(user => nameOf(user.repositoryId)).join(', ')}` : session.unused ? 'Sem app usando' : '',
].filter(Boolean).join(' · ');

const rowOfSession = (session: Session, names: Names): RowView => ({ id: session.id, state: session.state, kind: kindLabel(session), label: names.nameOf(session.repositoryId), ...sessionCodeParts(session),
  stage: stageOf(session, names), variant: session.variant ?? '', platform: session.platform ?? '', device: session.device ?? '', status: statusOf(session), createdAt: session.createdAt, updatedAt: session.updatedAt,
  ended: terminalStates.has(session.state), relation: relationOf(session, names) });
const rowOfInstall = (operation: InstallOperation, { nameOf, stagesOf }: Names): RowView => {
  const { source } = operation;
  return { id: operation.id, state: operation.state, kind: kindLabel(operation), label: source.kind === 'branch' ? nameOf(source.repositoryId) : source.name || 'Arquivo', ...installCodeParts(operation),
    stage: source.kind === 'branch' ? stageLabel(stagesOf(source.repositoryId), source.stage) : '', variant: source.variant ?? '', platform: operation.platform, device: operation.device.name,
    status: installStatus(operation), createdAt: operation.createdAt, updatedAt: operation.updatedAt, ended: !isActive(operation), relation: '' };
};

/** Sessions and installs are one list, newest first. */
export const rowsOf = (sessions: Session[], operations: InstallOperation[], names: Names): RowView[] =>
  [...sessions.map(session => rowOfSession(session, names)), ...operations.map(operation => rowOfInstall(operation, names))].sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));

const SEARCHED = ['label', 'code', 'version', 'stage', 'variant'] as const;
export function searchRows(rows: RowView[], text: string) {
  const needle = text.trim().toLowerCase();
  return needle ? rows.filter(row => SEARCHED.some(field => row[field].toLowerCase().includes(needle))) : rows;
}
/** An item in the picker of the open one. */
export const choiceOf = (row: RowView) => ({ id: row.id, text: [row.label, row.stage, platformName(row.platform), row.status[0]].filter(Boolean).join(' · ') });
