// @ts-check
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { isNewer } from '../../../../../shared/domain/values/order/version-order.mjs';
import { exec } from '../../../../../shared/process/execution/child/child.mjs';
import { resolveBinary } from '../../../../../shared/process/execution/binary/resolve-binary.mjs';
import { remember } from '../../../../toolchain/infrastructure/environment/tools/tool-probes.mjs';
import { FOUND_TTL_MS } from '../../../../toolchain/infrastructure/environment/tools/tool-probes.constants.mjs';
import { writeInCopy } from './write-in-copy.mjs';

async function askOldest() {
  try {
    const { stdout } = await exec(await resolveBinary('xcrun'), ['--sdk', 'iphoneos', '--show-sdk-path'], { timeout: 30000 });
    return JSON.parse(await readFile(path.join(stdout.trim(), 'SDKSettings.json'), 'utf8')).SupportedTargets?.iphoneos?.MinimumDeploymentTarget ?? null;
  } catch { return null; }
}

/** The oldest iOS this Mac's Xcode compiles for, as its own SDK says; null when it cannot be read. Kept as every answer of Xcode is: the plan asks it too. @returns {Promise<string | null>} */
export const oldestTarget = () => remember('ios-oldest-target', askOldest, found => found ? FOUND_TTL_MS : 0);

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
      const next = text.replace(/(\bIPHONEOS_DEPLOYMENT_TARGET = )([\d.]+)(?=;)/g, (all, key, version) => { if (!isNewer(oldest, version)) return all; found.push(version); return key + oldest; });
      if (found.length && await writeInCopy(work, [[file, next]])) for (const version of found) if (!lowest || isNewer(lowest, version)) lowest = version;
    }
  }
  return lowest;
}
