// @ts-check
import { trustRoots } from '../../../../source/infrastructure/live-sync/android-network.mjs';
import { companyAuthorities } from '../../../../toolchain/infrastructure/environment/certificates/corporate-ca.mjs';
import { createXcodeFit } from '../xcode/fit-to-xcode.mjs';

/**
 * What the session's copy of an Android project needs to run from this computer: where a VPN or the network gives servers a certificate of its own, the app opens as the computer's browser does.
 * @param {{ work: string, tell: (severity: 'info' | 'warn', code: string, message: string) => unknown, authorities?: () => Promise<string[]> }} options
 */
function createAndroidFit({ work, tell, authorities = companyAuthorities }) {
  let told = false;
  return async () => {
    // Always in the same order: the app compiled with them is reused while they are the same.
    const trusted = (await authorities()).sort();
    if (!trusted.length || !(await trustRoots(work, `${trusted.join('\n')}\n`)) || told) return;
    told = true;
    await tell('info', 'ANDROID_TRUST_SHARED', 'O app de teste aceita os mesmos certificados que este computador aceita, como o da VPN da empresa, só na cópia da sessão; o seu projeto e o aparelho não mudam.');
  };
}

/** Makes the session's copy ready for this computer and the device, for either platform; it can be called again whenever the project's own steps may have written the native project again. @param {{ work: string, platform: string, tell: (severity: 'info' | 'warn', code: string, message: string) => unknown, authorities?: () => Promise<string[]> }} options */
export const createCopyFit = ({ platform, ...options }) => platform === 'ios' ? createXcodeFit(options) : createAndroidFit(options);
