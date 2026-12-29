// @ts-check
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { exec } from '../../../../../shared/process/execution/child/child.mjs';
import { resolveBinary } from '../../../../../shared/process/execution/binary/resolve-binary.mjs';
import { writeInCopy } from './write-in-copy.mjs';

/** The oldest iOS this Mac's Xcode compiles for, as its own SDK says; null when it cannot be read. @returns {Promise<string | null>} */
export async function oldestTarget() {
  try {
    const { stdout } = await exec(await resolveBinary('xcrun'), ['--sdk', 'iphoneos', '--show-sdk-path'], { timeout: 30000 });
    return JSON.parse(await readFile(path.join(stdout.trim(), 'SDKSettings.json'), 'utf8')).SupportedTargets?.iphoneos?.MinimumDeploymentTarget ?? null;
  } catch { return null; }
}

const older = (/** @type {string} */ left, /** @type {string} */ right) => left.localeCompare(right, 'en', { numeric: true }) < 0;

/** Raises, only in the session's copy, the targets this Xcode refuses to compile; the ones it accepts stay as they are. @param {string} work @param {string | null} oldest @returns {Promise<string | null>} the oldest target that was raised */
export async function raiseTargets(work, oldest) {
  if (!oldest) return null;
  /** @type {string | null} */
  let lowest = null;
  for (const folder of ['ios/App', 'ios/App/Pods']) {
    for (const name of (await readdir(path.join(work, folder)).catch(() => /** @type {string[]} */ ([]))).filter(name => name.endsWith('.xcodeproj'))) {
      const file = path.join(work, folder, name, 'project.pbxproj'), text = await readFile(file, 'utf8').catch(() => '');
      /** @type {string[]} */
      const found = [];
      const next = text.replace(/(\bIPHONEOS_DEPLOYMENT_TARGET = )([\d.]+)(?=;)/g, (all, key, version) => { if (!older(version, oldest)) return all; found.push(version); return key + oldest; });
      if (found.length && await writeInCopy(work, [[file, next]])) for (const version of found) if (!lowest || older(version, lowest)) lowest = version;
    }
  }
  return lowest;
}
