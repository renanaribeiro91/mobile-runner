import path from 'node:path';
import { requireCondition } from '../../../shared/domain/errors/errors.mjs';
import { installProblem, platformOfFile } from '../domain/install-compat.mjs';

/** What a request to install means: the file or the Branch, and the device it goes to. Nothing is installed here. */
export function createInstallRequests({ devices, readPackage }) {
  /** The device the file would go to and whether it can work there, before anything is installed. */
  async function check({ path: file, device }) {
    const app = await readPackage(file);
    const platform = platformOfFile(app.kind);
    const target = (await devices.listTargets(platform)).find(item => item.id === device);
    requireCondition(target, 'DEVICE_SELECTION_REQUIRED');
    const facts = target.state === 'ATTACHED' ? await devices.deviceFacts(platform, target.id) : { platform, physical: Boolean(target.physical) };
    return { platform, kind: app.kind, appId: app.appId, name: app.name || path.basename(file), device: { id: target.id, name: target.name }, problem: installProblem(app, facts) };
  }

  async function targetFor(platform, requested) {
    const target = devices.chooseTarget(await devices.listTargets(platform), requested);
    requireCondition(target, requested ? 'DEVICE_SELECTION_REQUIRED' : 'INSTALL_NO_DEVICE');
    requireCondition(target.state !== 'IMAGE_MISSING', 'AVD_IMAGE_MISSING');
    return { id: target.id, name: target.name };
  }
  const identityOf = (platform, device) => devices.deviceIdentity?.(platform, device.id) ?? device.id;

  async function draft(request) {
    if (request.intent) {
      const { intent } = request;
      requireCondition(intent?.sourceMode === 'ref' && ['android', 'ios'].includes(intent.platform), 'INSTALL_BRANCH_REQUIRED');
      const device = await targetFor(intent.platform, intent.device);
      return { kind: 'branch', platform: intent.platform, device, identity: await identityOf(intent.platform, device), request: { intent: { ...intent, device: device.id } },
        source: { kind: 'branch', repositoryId: intent.repositoryId, stage: intent.stage, ...(intent.variant ? { variant: intent.variant } : {}), ref: intent.ref } };
    }
    requireCondition(typeof request.path === 'string' && request.path, 'INSTALL_FILE_UNREADABLE');
    const app = await readPackage(request.path);
    const platform = platformOfFile(app.kind);
    requireCondition(platform, 'INSTALL_FILE_UNSUPPORTED');
    requireCondition(app.appId, 'INSTALL_FILE_UNREADABLE');
    const device = await targetFor(platform, request.device);
    return { kind: 'file', platform, device, identity: await identityOf(platform, device), request: { path: request.path, device: device.id, ...(request.androidUser !== undefined ? { androidUser: request.androidUser } : {}) },
      source: { kind: 'file', name: app.name || path.basename(request.path), appId: app.appId, ...(app.version ? { version: app.version } : {}) } };
  }

  return { check, draft };
}
