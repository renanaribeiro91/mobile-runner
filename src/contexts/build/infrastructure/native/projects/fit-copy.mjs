// @ts-check
import { computerRoots } from '../../../../device-route/infrastructure/certificates/trusted-roots.mjs';
import { trustRoots } from '../../../../source/infrastructure/live-sync/android-network.mjs';
import { createXcodeFit } from '../xcode/fit-to-xcode.mjs';

/**
 * What the session's copy of an Android project needs to run from this computer: where a VPN or the network gives servers a certificate of its own, the app opens as the computer's browser does.
 * @param {{ work: string, tell: (severity: 'info' | 'warn', code: string, message: string) => unknown, roots?: () => string }} options
 */
function createAndroidFit({ work, tell, roots = computerRoots }) {
  let told = false;
  return async () => {
    const pem = roots();
    if (!pem || !(await trustRoots(work, pem)) || told) return;
    told = true;
    await tell('info', 'ANDROID_TRUST_SHARED', 'O app de teste aceita os mesmos certificados que este computador aceita, como o da VPN da empresa, só na cópia da sessão; o seu projeto e o aparelho não mudam.');
  };
}

/** Makes the session's copy ready for this computer and the device, for either platform; it can be called again whenever the project's own steps may have written the native project again. @param {{ work: string, platform: string, tell: (severity: 'info' | 'warn', code: string, message: string) => unknown, roots?: () => string }} options */
export const createCopyFit = ({ platform, ...options }) => platform === 'ios' ? createXcodeFit(options) : createAndroidFit(options);
