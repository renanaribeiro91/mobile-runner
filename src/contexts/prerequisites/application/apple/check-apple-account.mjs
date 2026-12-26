// @ts-check
import { appleAccountVerdict } from '../../../devices/domain/identity/apple/apple-account.mjs';
import { macTeams } from '../../../devices/infrastructure/ios/device/signing/signing-team.mjs';
import { macFix } from '../../domain/prerequisite-fixes.mjs';

/** The person's Apple account in Xcode, against the teams the projects sign with. Without Xcode there is nowhere to put one, so nothing is said yet. @param {Promise<{ status: string }>} xcode @param {Promise<{ ios: { name: string, teams?: string[] }[] }>} needs */
export async function appleAccountItem(xcode, needs, readTeams = macTeams) {
  if ((await xcode).status === 'missing') return null;
  const [teams, { ios }] = await Promise.all([readTeams(), needs]);
  const { ok, message } = appleAccountVerdict({ teams, projects: ios.map(({ name, teams: own }) => ({ name, teams: own ?? [] })) });
  return { id: 'apple-account', status: ok ? 'ok' : 'warn', ...(ok ? {} : { code: 'APPLE_ACCOUNT_MISSING' }), message, fix: macFix('apple-account') };
}
