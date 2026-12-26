import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { exec } from '../../../../../shared/process/execution/child/child.mjs';
import { deviceId, appIdPattern } from './device-command.constants.mjs';

export const run = async (file, args, timeout = 30000) => (await exec(file, args, { timeout, maxBuffer: 8 * 1024 * 1024 })).stdout;
export const checkedApp = (device, appId) => requireCondition(deviceId.test(device) && appIdPattern.test(appId), 'COMMAND_INVALID');
