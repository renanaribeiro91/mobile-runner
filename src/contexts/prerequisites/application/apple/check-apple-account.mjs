// @ts-check
import { appleAccountVerdict } from '../../../devices/domain/identity/apple/apple-account.mjs';
import { macSigning } from '../../../devices/infrastructure/ios/device/signing/signing-team.mjs';
import { macFix } from '../../domain/prerequisite-fixes.mjs';

/** The person's Apple account in Xcode, against the teams the projects sign with. Without Xcode there is nowhere to put one, so nothing is said yet. @param {Promise<{ status: string }>} xcode @param {Promise<{ ios: { name: string, teams?: string[] }[] }>} needs */
export async function appleAccountItem(xcode, needs, readSigning = macSigning) {
  if ((await xcode).status === 'missing') return null;
  const [{ teams, signedIn }, { ios }] = await Promise.all([readSigning(), needs]);
  // Preferences that could not be read say nothing about the account, and neither does this line.
  if (!teams.length && signedIn === undefined) return null;
  const { ok, message } = appleAccountVerdict({ teams, signedIn, projects: ios.map(({ name, teams: own }) => ({ name, teams: own ?? [] })) });
  return { id: 'apple-account', status: ok ? 'ok' : 'warn', ...(ok ? {} : { code: 'APPLE_ACCOUNT_MISSING' }), message, fix: macFix('apple-account') };
}
