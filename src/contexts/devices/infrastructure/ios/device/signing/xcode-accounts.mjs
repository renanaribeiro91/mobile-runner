// @ts-check
import { runPlain } from './team-certificates.mjs';

/** One record of Xcode's preferences; undefined when this Xcode does not have it or it cannot be read. @param {typeof runPlain} run @param {string} plist @param {string} key */
const record = (run, plist, key) => run('/usr/bin/plutil', ['-extract', key, 'json', '-o', '-', '-'], plist).then(text => JSON.parse(text)).catch(() => undefined);

/**
 * The Apple accounts of Xcode (Ajustes > Contas) as Xcode itself records them: whether there is one, and the teams it already listed for them, with whether each is the free Personal Team.
 * Xcode keeps the two apart: an account is there from the sign-in, its teams only after Xcode asks Apple for them. `signedIn` is undefined when the preferences could not be read, which is never "no account".
 * @param {{ run?: typeof runPlain }} [deps] @returns {Promise<{ signedIn: boolean | undefined, teams: { id: string, name?: string, free: boolean }[] }>}
 */
export async function xcodeAccounts({ run = runPlain } = {}) {
  const plist = await run('/usr/bin/defaults', ['export', 'com.apple.dt.Xcode', '-']).catch(() => null);
  if (plist === null) return { signedIn: undefined, teams: [] };
  // The second name is the one of Xcode 15 and older.
  const [current, older, listed] = await Promise.all(['IDEProvisioningTeamByIdentifier', 'IDEProvisioningTeams', 'DVTDeveloperAccountManagerAppleIDLists'].map(key => record(run, plist, key)));
  const found = [current, older].flatMap(teams => Object.values(teams ?? {}).flat()).filter(team => /^[A-Z0-9]{10}$/.test(team?.teamID ?? ''))
    .map(team => ({ id: team.teamID, ...(team.teamName ? { name: String(team.teamName) } : {}), free: team.isFreeProvisioningTeam === 1 || team.isFreeProvisioningTeam === true }));
  const teams = [...new Map(found.map(team => [team.id, team])).values()];
  const accounts = Object.values(listed ?? {}).flat().filter(account => account?.identifier || account?.username);
  return { signedIn: teams.length > 0 || accounts.length > 0, teams };
}
