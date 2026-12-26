import type { Link, LinkProvider, LinkRow } from '../../choice/types/session-choice.types';

export const linkTo = (repositoryId: string, ref: string): Link => ref ? { repositoryId, sourceMode: 'ref', ref } : { repositoryId, sourceMode: 'local' };
export const sameRef = (item: LinkProvider['running'][number], ref: string) => ref ? item.version.sourceMode === 'ref' && item.version.ref === ref : item.version.sourceMode === 'local';
export const runsIn = (provider: LinkProvider, ref: string) => provider.running.some(item => sameRef(item, ref));
export const linkKey = (repositoryId: string, ref: string) => JSON.stringify([repositoryId, ref]);
/** Why a chosen branch cannot serve its row, or '' when it can or is still unknown: an unknown answer never blocks, the plan decides then. */
export const linkMismatch = (offer: string | null | undefined, row: LinkRow, label: string) =>
  offer === undefined || offer === row.name ? '' : offer === null ? 'Esta versão não tem a configuração do Runner.' : `Esta versão não oferece ${label}.`;
const sinceText = (since?: string) => {
  const date = since ? new Date(since) : null;
  if (!date || Number.isNaN(date.getTime())) return '';
  const time = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return `desde ${date.toDateString() === new Date().toDateString() ? time : `${date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${time}`}`;
};
export const runningFact = (item: LinkProvider['running'][number]) => [item.version.sourceMode === 'ref' ? item.version.ref : item.branch ? `${item.branch} · local` : 'pasta local', item.port ? `porta ${item.port}` : '', sinceText(item.since)].filter(Boolean).join(' · ');
export const folderText = (provider: LinkProvider) => [provider.current.branch, 'local'].filter(Boolean).join(' · ') + (provider.current.changes ? ` · ${provider.current.changes === 1 ? '1 alteração' : `${provider.current.changes} alterações`}` : '');
export const providerOf = (row: LinkRow, picked: Record<string, string>) => row.providers.find(item => item.repositoryId === picked[row.name]) ?? row.providers[0];
