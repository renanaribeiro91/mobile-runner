// @ts-check
import { execFile } from '../../../../../shared/process/execution/child.mjs';
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { resolveBinary } from '../../../../../shared/process/execution/resolve-binary.mjs';

const IDENTITY = /^\s*\d+\)\s+([0-9A-F]{40})\s+"((?:Apple Development|iPhone Developer)[^"]*)"/gm;
const TEAM = /\bOU\s*=\s*([A-Z0-9]{10})\b/;
const TEAM_NAME = /(?:^|[,\s])O\s*=\s*((?:[^,\\]|\\.)+)/;

/** The development identities of `security find-identity -v -p codesigning`: only those whose private key is in this Mac's keychain and that have not expired. @param {string} listing */
export function parseIdentities(listing) {
  return [...listing.matchAll(IDENTITY)].map(match => ({ hash: match[1], name: match[2] }));
}

/** The team a development certificate was issued to: the organizational unit of its subject. @param {string} subject */
export const teamOfSubject = subject => TEAM.exec(subject)?.[1];

/** The name of the team in a development certificate's subject (its organization), when it has one. @param {string} subject */
export const teamNameOfSubject = subject => TEAM_NAME.exec(subject)?.[1].replace(/\\(.)/g, '$1').trim() || undefined;

/** Runs a program with no shell and feeds it `input`; resolves with its output. @type {(file: string, args: string[], input?: string) => Promise<string>} */
const runPlain = (file, args, input) => new Promise((resolve, reject) => {
  const child = execFile(file, args, { timeout: 30000, maxBuffer: 1 << 20 }, (error, stdout) => error ? reject(error) : resolve(stdout));
  child.stdin?.end(input ?? '');
});

/**
 * The Apple teams this Mac can sign for, from the development certificates in its keychain (the ones Xcode created for the person's accounts). Nothing
 * is asked or stored: no password, no key material, only the team id printed in each certificate's subject.
 * @param {{ run?: typeof runPlain }} [deps]
 * @returns {Promise<{ id: string, name?: string }[]>}
 */
export async function signingTeams({ run = runPlain } = {}) {
  const security = await resolveBinary('security', { extraDirs: ['/usr/bin'] }).catch(() => { throw new RunnerError('TOOLCHAIN_MISSING', { tool: 'security' }); });
  const openssl = await resolveBinary('openssl', { extraDirs: ['/usr/bin'] }).catch(() => { throw new RunnerError('TOOLCHAIN_MISSING', { tool: 'openssl' }); });
  const identities = parseIdentities(await run(security, ['find-identity', '-v', '-p', 'codesigning']).catch(() => ''));
  /** @type {Map<string, string | undefined>} */
  const teams = new Map();
  for (const { name } of identities) {
    const pem = await run(security, ['find-certificate', '-c', name, '-p']).catch(() => '');
    const subject = await run(openssl, ['x509', '-noout', '-subject', '-nameopt', 'RFC2253'], pem).catch(() => '');
    const id = teamOfSubject(subject);
    if (id && !teams.get(id)) teams.set(id, teamNameOfSubject(subject));
  }
  return [...teams].sort(([a], [b]) => a.localeCompare(b)).map(([id, name]) => ({ id, ...(name ? { name } : {}) }));
}

/** The id of the team to sign with: the only one, or, with several, the one the person chose. No team at all is `WDA_NO_SIGNING_TEAM`. @param {{ id: string }[]} teams @param {string} [preferred] */
export function chooseTeam(teams, preferred) {
  if (preferred && teams.some(team => team.id === preferred)) return preferred;
  if (!teams.length) throw new RunnerError('WDA_NO_SIGNING_TEAM');
  return teams[0].id;
}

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

/** Every team this Mac can sign for: the ones with a development certificate here and the ones of the accounts in Xcode (which creates the certificate). @param {{ run?: typeof runPlain }} [deps] */
export async function macTeams(deps) {
  const [certified, accounts] = await Promise.all([signingTeams(deps).catch(() => []), accountTeams(deps)]);
  const known = new Map(accounts.map(team => [team.id, team]));
  return [...certified.map(team => ({ ...team, name: team.name ?? known.get(team.id)?.name, free: known.get(team.id)?.free ?? false, certified: true })),
    ...accounts.filter(team => !certified.some(item => item.id === team.id)).map(team => ({ ...team, certified: false }))];
}

/**
 * The team an iPhone build signs with when the project and its profiles name none: the person's choice; else a paid team this Mac has a development certificate for;
 * else a paid team of the Xcode accounts (Xcode creates the certificate); the free Personal Team last. The id is the 10-character Team ID, never the name. Null without any.
 * @param {string} [preferred] @param {{ run?: typeof runPlain }} [deps]
 */
export async function buildSigningTeam(preferred, deps) {
  const all = await macTeams(deps);
  const rank = team => (team.free ? 2 : 0) + (team.certified ? 0 : 1);
  return all.find(team => team.id === preferred) ?? [...all].sort((a, b) => rank(a) - rank(b))[0] ?? null;
}
