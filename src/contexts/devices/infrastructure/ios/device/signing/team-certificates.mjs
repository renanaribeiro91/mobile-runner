// @ts-check
import { execFile } from '../../../../../../shared/process/execution/child/child.mjs';
import { RunnerError } from '../../../../../../shared/domain/errors/errors.mjs';
import { resolveBinary } from '../../../../../../shared/process/execution/binary/resolve-binary.mjs';
import { IDENTITY, TEAM, TEAM_NAME } from './team-certificates.constants.mjs';

/** The development identities of `security find-identity -v -p codesigning`: only those whose private key is in this Mac's keychain and that have not expired. @param {string} listing */
export function parseIdentities(listing) {
  return [...listing.matchAll(IDENTITY)].map(match => ({ hash: match[1], name: match[2] }));
}

/** The team a development certificate was issued to: the organizational unit of its subject. @param {string} subject */
export const teamOfSubject = subject => TEAM.exec(subject)?.[1];

/** The name of the team in a development certificate's subject (its organization), when it has one. @param {string} subject */
export const teamNameOfSubject = subject => TEAM_NAME.exec(subject)?.[1].replace(/\\(.)/g, '$1').trim() || undefined;

/** Runs a program with no shell and feeds it `input`; resolves with its output. @type {(file: string, args: string[], input?: string) => Promise<string>} */
export const runPlain = (file, args, input) => new Promise((resolve, reject) => {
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
