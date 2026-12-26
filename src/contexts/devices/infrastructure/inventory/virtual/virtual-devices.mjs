import { toolFailure } from '../../../../../shared/process/failures/tool-failure.mjs';
import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { androidDeviceName, isCreatedAvd } from '../../../domain/identity/virtual/android-models.mjs';
import { isCreatedSimulator, simulatorDeviceName } from '../../../domain/identity/virtual/simulator-models.mjs';
import { udid } from './virtual-devices.constants.mjs';
import { realTools } from './virtual-device-tools.mjs';
import { androidChoices, simulatorChoices } from './virtual-device-choices.mjs';

/**
 * Creates a virtual device from a model and a system the tools offer right now (what the window shows may be old, and an agent's words are never trusted).
 * Returns the device as the list shows it.
 */
export async function createVirtualDevice(platform, { model, system }, tools = realTools) {
  requireCondition(platform === 'android' || platform === 'ios', 'UNSUPPORTED_PROFILE');
  if (platform === 'ios') {
    const choices = await simulatorChoices(tools);
    const picked = choices.models.find(item => item.id === model), runtime = choices.systems.find(item => item.id === system);
    requireCondition(picked && runtime && picked.systems.includes(runtime.id), 'DEVICE_MODEL_INVALID');
    const listing = JSON.parse(await tools.simctl(['list', 'devices', '--json']));
    const name = simulatorDeviceName(picked.name, (listing.devices?.[runtime.id] ?? []).map(device => device.name));
    const id = (await tools.simctl(['create', name, picked.id, runtime.id]).catch(error => { throw toolFailure('DEVICE_CREATE_FAILED', error, 'Criar aparelho'); })).trim();
    requireCondition(udid.test(id), 'DEVICE_CREATE_FAILED');
    return { id, name };
  }
  const choices = await androidChoices(tools);
  const picked = choices.models.find(item => item.id === model), image = choices.systems.find(item => item.id === system);
  requireCondition(picked && image, 'DEVICE_MODEL_INVALID');
  const name = androidDeviceName({ model: picked.id, api: image.api, tag: image.tag }, await tools.avdNames(choices.manager));
  // The image's own SDK holds it; avdmanager looks for it there.
  const sdk = tools.hasTool(image.sdk, 'avdmanager') ? image.sdk : choices.manager;
  await tools.avdmanager(sdk, ['create', 'avd', '--name', name, '--package', image.id, '--device', picked.id], 'no\n').catch(error => { throw toolFailure('DEVICE_CREATE_FAILED', error, 'Criar aparelho'); });
  requireCondition((await tools.avdNames(choices.manager)).includes(name), 'DEVICE_CREATE_FAILED');
  return { id: `avd:${name}`, name };
}

/** Removes a virtual device, only one the Runner created and only while it is off. */
export async function deleteVirtualDevice(platform, id, tools = realTools) {
  requireCondition(platform === 'android' || platform === 'ios', 'UNSUPPORTED_PROFILE');
  if (platform === 'ios') {
    requireCondition(udid.test(id), 'DEVICE_NOT_OWN');
    const found = Object.values(JSON.parse(await tools.simctl(['list', 'devices', '--json'])).devices ?? {}).flat().find(device => device.udid === id);
    requireCondition(found, 'DEVICE_UNREACHABLE');
    requireCondition(isCreatedSimulator(found.name), 'DEVICE_NOT_OWN');
    requireCondition(found.state === 'Shutdown', 'DEVICE_IN_USE');
    await tools.simctl(['delete', id]).catch(error => { throw toolFailure('DEVICE_DELETE_FAILED', error, 'Apagar aparelho'); });
    return { id };
  }
  const name = id.startsWith('avd:') ? id.slice(4) : '';
  requireCondition(isCreatedAvd(name), 'DEVICE_NOT_OWN');
  const manager = tools.sdks().find(sdk => tools.hasTool(sdk, 'avdmanager') && tools.hasTool(sdk, 'emulator'));
  requireCondition(manager, 'TOOLCHAIN_MISSING', { tool: 'avdmanager' });
  requireCondition((await tools.avdNames(manager)).includes(name), 'DEVICE_UNREACHABLE');
  requireCondition(!(await tools.avdRunning(name)), 'DEVICE_IN_USE');
  await tools.avdmanager(manager, ['delete', 'avd', '--name', name]).catch(error => { throw toolFailure('DEVICE_DELETE_FAILED', error, 'Apagar aparelho'); });
  requireCondition(!(await tools.avdNames(manager)).includes(name), 'DEVICE_DELETE_FAILED');
  return { id };
}
