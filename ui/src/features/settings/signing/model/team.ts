import type { SigningTeams, Team } from '../types/signing-team.types';

export const labelOf = (team: Team) => team.name ? `${team.name} (${team.id})` : team.id;
export const isTeam = (item: unknown): item is Team => !!item && typeof (item as Team).id === 'string' && ((item as Team).name === undefined || typeof (item as Team).name === 'string');
export const noTeams: SigningTeams = { teams: [], chosen: '', vanished: '', unreadable: false };
export function teamsFrom({ signingTeams, iosSigningTeam }: { signingTeams?: unknown; iosSigningTeam?: string | null }): SigningTeams {
  const teams = Array.isArray(signingTeams) ? signingTeams.filter(isTeam) : [], preferred = iosSigningTeam ?? '';
  const present = teams.some(team => team.id === preferred);
  return { teams, chosen: present ? preferred : '', vanished: preferred && teams.length && !present ? preferred : '', unreadable: false };
}
