// @ts-check
import { runPlain } from './team-certificates.mjs';

/**
 * The teams Xcode itself lists for the person's Apple accounts (Ajustes > Contas), with whether each is the free Personal Team. Empty off macOS or without accounts.
 * @param {{ run?: typeof runPlain }} [deps] @returns {Promise<{ id: string, name?: string, free: boolean }[]>}
 */
export async function accountTeams({ run = runPlain } = {}) {
  try {
    const plist = await run('/usr/bin/defaults', ['export', 'com.apple.dt.Xcode', '-']);
    const json = JSON.parse(await run('/usr/bin/plutil', ['-extract', 'IDEProvisioningTeamByIdentifier', 'json', '-o', '-', '-'], plist));
    return Object.values(json ?? {}).flat().filter(team => /^[A-Z0-9]{10}$/.test(team?.teamID ?? ''))
      .map(team => ({ id: team.teamID, ...(team.teamName ? { name: String(team.teamName) } : {}), free: team.isFreeProvisioningTeam === 1 || team.isFreeProvisioningTeam === true }));
  } catch { return []; }
}
