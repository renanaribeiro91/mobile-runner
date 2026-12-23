import { promisify } from 'node:util';
import { requireCondition } from '../../../shared/domain/errors.mjs';
import { execFile } from '../../../shared/process/child.mjs';

export const exec = promisify(execFile);
export const run = async (file, args, timeout = 30000) => (await exec(file, args, { timeout, maxBuffer: 8 * 1024 * 1024 })).stdout;
export const deviceId = /^[A-Za-z0-9._:-]{1,128}$/;
const appIdPattern = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/;
export const checkedApp = (device, appId) => requireCondition(deviceId.test(device) && appIdPattern.test(appId), 'COMMAND_INVALID');
