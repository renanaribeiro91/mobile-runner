// @ts-check
import { exec } from '../../../../shared/process/execution/child/child.mjs';
import { SIMULATOR_IMAGES } from './xcode.constants.mjs';

/** Whether an iPhone simulator is installed, by the Mac's own record of them: it is readable even while Xcode refuses to answer. */
export const iosRuntimeOnDisk = (read = () => exec('/usr/bin/plutil', ['-p', SIMULATOR_IMAGES], { timeout: 5000 })) =>
  read().then(({ stdout }) => /SimRuntime\.iOS-/.test(stdout), () => false);
