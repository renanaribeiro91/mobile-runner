// @ts-check
import { RunnerError } from '../../../../../../shared/domain/errors/errors.mjs';
import { runPlain, signingTeams } from './team-certificates.mjs';
import { xcodeAccounts } from './xcode-accounts.mjs';

/** The id of the team to sign with: the only one, or, with several, the one the person chose. No team at all is `WDA_NO_SIGNING_TEAM`. @param {{ id: string }[]} teams @param {string} [preferred] */
export function chooseTeam(teams, preferred) {
  if (preferred && teams.some(team => team.id === preferred)) return preferred;
  if (!teams.length) throw new RunnerError('WDA_NO_SIGNING_TEAM');
  return teams[0].id;
}

/** Every team this Mac can sign for: the ones with a development certificate here and the ones of the accounts in Xcode (which creates the certificate), and whether Xcode has an account at all. @param {{ run?: typeof runPlain }} [deps] */
export async function macSigning(deps) {
  const [certified, { signedIn, teams: accounts }] = await Promise.all([signingTeams(deps).catch(() => []), xcodeAccounts(deps)]);
  const known = new Map(accounts.map(team => [team.id, team]));
  const teams = [...certified.map(team => ({ ...team, name: team.name ?? known.get(team.id)?.name, free: known.get(team.id)?.free ?? false, certified: true })),
    ...accounts.filter(team => !certified.some(item => item.id === team.id)).map(team => ({ ...team, certified: false }))];
  return { signedIn, teams };
}

/**
 * The team an iPhone build signs with when the project and its profiles name none: the person's choice; else a paid team this Mac has a development certificate for;
 * else a paid team of the Xcode accounts (Xcode creates the certificate); the free Personal Team last. The id is the 10-character Team ID, never the name. Null without any.
 * @param {string} [preferred] @param {{ run?: typeof runPlain }} [deps]
 */
export async function buildSigningTeam(preferred, deps) {
  const { teams: all } = await macSigning(deps);
  const rank = team => (team.free ? 2 : 0) + (team.certified ? 0 : 1);
  return all.find(team => team.id === preferred) ?? [...all].sort((a, b) => rank(a) - rank(b))[0] ?? null;
}
