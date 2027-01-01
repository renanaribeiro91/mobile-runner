// @ts-check
import { X509Certificate } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { companyAuthorities } from '../../../../../toolchain/infrastructure/environment/certificates/corporate-ca.mjs';
import { run as runTool } from '../../../connection/command/device-command.mjs';
import { TRUST_FILES, TRUST_STORE } from './simulator-trust.constants.mjs';

const DEVICES = path.join(os.homedir(), 'Library/Developer/CoreSimulator/Devices');

/** The Simulator only takes authorities that sign themselves, and an expired one helps nobody. @param {string} pem @param {number} now */
function usableRoot(pem, now) {
  const certificate = new X509Certificate(pem);
  return certificate.subject === certificate.issuer && Date.parse(certificate.validFrom) <= now && now <= Date.parse(certificate.validTo)
    ? { pem, fingerprint: Buffer.from(certificate.fingerprint256.replaceAll(':', ''), 'hex') } : null;
}

/**
 * Makes a Simulator accept the authorities this Mac accepts beyond the public ones, so an app opens behind a VPN that replaces the servers' certificates. What the Simulator already
 * has is read from its own trust store, so an erased one receives them again and nothing is repeated. An authority that is only stored in the Mac, without being trusted by it, stays out.
 * Returns how many were added; a failure leaves the Simulator as it was and never stops the app. Only for a Simulator: an iPhone is never changed.
 * @param {string} tool @param {string} device
 * @param {{ run?: typeof runTool, authorities?: () => Promise<string[]>, devices?: string, now?: number }} [options]
 */
export async function shareTrust(tool, device, { run = runTool, authorities = companyAuthorities, devices = DEVICES, now = Date.now() } = {}) {
  const store = Buffer.concat(await Promise.all(TRUST_FILES.map(name => readFile(path.join(devices, device, TRUST_STORE, name)).catch(() => Buffer.alloc(0)))));
  const missing = (await authorities().catch(() => [])).flatMap(pem => usableRoot(pem, now) ?? []).filter(root => !store.includes(root.fingerprint));
  if (!missing.length) return 0;
  const folder = await mkdtemp(path.join(os.tmpdir(), 'mobile-runner-trust-')), file = path.join(folder, 'authority.pem');
  let added = 0;
  try {
    for (const { pem } of missing) {
      await writeFile(file, pem, { mode: 0o600 });
      const trusted = await run('/usr/bin/security', ['verify-cert', '-c', file, '-L']).then(() => true, () => false);
      if (trusted && await run(tool, ['simctl', 'keychain', device, 'add-root-cert', file]).then(() => true, () => false)) added += 1;
    }
  } finally { await rm(folder, { recursive: true, force: true }); }
  return added;
}
