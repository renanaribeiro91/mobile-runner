import { errorMessages } from '../../../../../../shared/domain/errors/error-messages.mjs';
import { requireCondition } from '../../../../../../shared/domain/errors/errors.mjs';
import { isPhysicalIos } from '../../../../../devices/infrastructure/ios/device/devicectl/physical-iphone.mjs';
import { assertInstallable } from '../../../../../installs/domain/install-compat.mjs';
import { isPackagedPhone } from '../../../../../installs/infrastructure/packaged-phones.mjs';

/** Which device a native session builds for and installs on. */
export function createNativeDevice({ devices, packageReader, phase, prepareControl, root, runnerNote, takeDevice }) {
  /** The device of a session that runs from the dev server, and whether its app must go packaged. */
  async function takeLiveDevice(entry, intent, signal) {
    // Live Reload compiles the dev server's address into the app, so the device must be known before the build.
    const liveTarget = !entry.install ? await takeDevice(entry, intent, signal) : null;
    if (!liveTarget) return { liveTarget, packaged: false };
    prepareControl(entry.id, intent.platform, liveTarget.id);
    // A phone where the app needs a secure address (an earlier session said so) runs it packaged: its own origin is secure, and the Runner only observes it.
    const packaged = isPhysicalIos(liveTarget.id) && await isPackagedPhone(root, intent.repositoryId, liveTarget.id).catch(() => false);
    if (packaged) await runnerNote(entry, 'info', 'APP_NEEDS_SECURE_ORIGIN', errorMessages.APP_NEEDS_SECURE_ORIGIN);
    return { liveTarget, packaged };
  }

  /** The device to install on, ready; undefined when the build is all there is to deliver. */
  async function targetFor({ entry, intent, signal, liveTarget }, receipt) {
    const installable = ['apk', 'app'].includes(receipt.kind) && receipt.appId;
    const targets = installable ? await devices.listTargets(intent.platform).catch(() => []) : [];
    if (entry.install) {
      requireCondition(installable, 'INSTALL_FILE_UNSUPPORTED');
      requireCondition(targets.length, 'INSTALL_NO_DEVICE');
    }
    if (!installable || !targets.length) return undefined;
    await phase(entry, 'PHASE_DEVICE', isPhysicalIos(intent.device) ? 'Conectando ao iPhone.'
      : intent.platform === 'ios' ? 'Preparando o simulador (liga o aparelho virtual se estiver desligado).'
        : 'Preparando o aparelho Android (liga o emulador se estiver desligado).');
    const target = liveTarget ?? await takeDevice(entry, intent, signal);
    if (entry.install) assertInstallable(await packageReader(receipt.file), await devices.deviceFacts(intent.platform, target.id));
    else prepareControl(entry.id, intent.platform, target.id);
    return target;
  }

  return { takeLiveDevice, targetFor };
}
