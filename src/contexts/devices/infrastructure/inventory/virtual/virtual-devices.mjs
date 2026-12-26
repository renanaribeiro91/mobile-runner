import { existsSync } from 'node:fs';
import { toolFailure } from '../../../../../shared/process/failures/tool-failure.mjs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { androidDeviceName, isCreatedAvd, parseAvdModels, parseSystemImages } from '../../../domain/identity/virtual/android-models.mjs';
import { isCreatedSimulator, parseSimulatorChoices, screenSize, simulatorDeviceName } from '../../../domain/identity/virtual/simulator-models.mjs';
import { exec } from '../../../../../shared/process/execution/child/child.mjs';
import { resolveBinary, spawnTarget } from '../../../../../shared/process/execution/binary/resolve-binary.mjs';
import { javaTrustOptions } from '../../../../toolchain/infrastructure/java/java-truststore.mjs';
import { avdRunning } from '../../android/emulator/avd.mjs';
import { androidSdks, androidTool, hostAvdArchitecture } from '../../../../toolchain/infrastructure/android/android-sdk.mjs';
import { androidAbi } from '../../../../toolchain/infrastructure/install/android/install-android-emulator.mjs';
import { sdkJavaHome } from '../../../../toolchain/infrastructure/install/android/install-android-sdk.mjs';
import { sdkTool, sdkToolEnv } from '../../../../toolchain/infrastructure/install/android/sdk-tool.mjs';
import { IMAGE_TAGS, udid } from './virtual-devices.constants.mjs';

const run = async (file, args, options = {}) => (await exec(file, args, { timeout: 60000, maxBuffer: 16 * 1024 * 1024, ...options })).stdout;

/** The Android system images installed in an SDK: one folder with a `package.xml` per package, named like the packages sdkmanager lists. */
export async function installedSystemImages(sdk, abi, { list = readdir, exists = existsSync } = {}) {
  const root = path.join(sdk, 'system-images');
  const found = [];
  for (const level of await list(root).catch(() => [])) {
    for (const tag of IMAGE_TAGS) if (exists(path.join(root, level, tag, abi, 'package.xml'))) found.push(`system-images;${level};${tag};${abi}`);
  }
  return found;
}

/** The programs the choices and the creation go through; a test replaces them. */
export const realTools = {
  sdks: () => androidSdks(),
  abi: async () => androidAbi(await hostAvdArchitecture()),
  images: installedSystemImages,
  hasTool: (sdk, name) => existsSync(name === 'emulator' ? path.join(sdk, 'emulator', process.platform === 'win32' ? 'emulator.exe' : 'emulator') : sdkTool(sdk, name)),
  // avdmanager answers its one question ("custom hardware profile?") from `input`, and needs the Java the Runner resolves.
  async avdmanager(sdk, args, input) {
    const javaHome = await sdkJavaHome();
    const env = sdkToolEnv({ sdk, javaHome, trust: await javaTrustOptions({ javaHome }) });
    const target = spawnTarget(sdkTool(sdk, 'avdmanager'), args, { env });
    const pending = exec(target.file, target.args, { ...target.options, env, timeout: 120000, maxBuffer: 8 * 1024 * 1024 });
    pending.child.stdin?.on('error', () => {});
    pending.child.stdin?.end(input ?? '');
    return (await pending).stdout;
  },
  async avdNames(sdk) {
    return (await run(await androidTool('emulator', process.env, sdk), ['-list-avds'])).split(/\r?\n/).map(line => line.trim()).filter(name => /^[A-Za-z0-9._-]+$/.test(name));
  },
  avdRunning,
  async simctl(args) { return run(await resolveBinary('xcrun'), ['simctl', ...args], { timeout: 120000 }); },
  async profile(bundlePath) {
    const file = path.join(bundlePath, 'Contents/Resources/profile.plist');
    return JSON.parse(await run(await resolveBinary('plutil', { extraDirs: ['/usr/bin'] }), ['-convert', 'json', '-o', '-', file], { timeout: 10000 }));
  },
};

/** The models and systems Android offers: the systems installed in an SDK that can also run and manage them, and the models of the first SDK that has the tools. */
async function androidChoices(tools) {
  const abi = await tools.abi();
  const systems = new Map();
  let manager = null;
  for (const sdk of tools.sdks()) {
    if (!tools.hasTool(sdk, 'avdmanager') || !tools.hasTool(sdk, 'emulator')) continue;
    manager ??= sdk;
    for (const system of parseSystemImages(await tools.images(sdk, abi), abi)) if (!systems.has(system.id)) systems.set(system.id, { ...system, sdk });
  }
  if (!systems.size) return { models: [], systems: [], need: 'android-emulator' };
  const listing = await deviceProfiles(tools, manager).catch(error => { throw toolFailure('DEVICE_MODELS_FAILED', error, 'Modelos de aparelho'); });
  const models = parseAvdModels(listing).map(model => ({ ...model, systems: [...systems.keys()] }));
  return { models, systems: [...systems.values()].sort((a, b) => Number(b.api) - Number(a.api) || a.tag.localeCompare(b.tag)), manager };
}

async function simulatorChoices(tools) {
  const [types, runtimes] = await Promise.all(['devicetypes', 'runtimes'].map(async kind => JSON.parse(await tools.simctl(['list', kind, '-j']))));
  const first = parseSimulatorChoices(types, runtimes);
  if (!first.systems.length) return { ...first, need: 'ios-simulator-runtime' };
  const bundles = new Map((types.devicetypes ?? []).map(type => [type.identifier, type.bundlePath]));
  const sizes = Object.fromEntries(await Promise.all(first.models.map(async model => [model.id, bundles.get(model.id) ? await sizeOf(tools, bundles.get(model.id)) : undefined])));
  return parseSimulatorChoices(types, runtimes, sizes);
}

// A model's screen never changes while Xcode stays the same: read once per bundle, not one plutil per model every time the list opens.
const SIZES = new WeakMap();
const sizeOf = (tools, bundle) => {
  if (!SIZES.has(tools)) SIZES.set(tools, new Map());
  const known = SIZES.get(tools);
  if (!known.has(bundle)) known.set(bundle, tools.profile(bundle).then(screenSize, () => undefined));
  return known.get(bundle);
};

// The hardware profiles belong to the SDK's tools: listed once per SDK (avdmanager starts a Java VM, about two seconds), not every time the list opens.
const PROFILES = new WeakMap();
const deviceProfiles = (tools, sdk) => {
  if (!PROFILES.has(tools)) PROFILES.set(tools, new Map());
  const known = PROFILES.get(tools);
  if (!known.has(sdk)) known.set(sdk, tools.avdmanager(sdk, ['list', 'device']).catch(error => { known.delete(sdk); throw error; }));
  return known.get(sdk);
};

const strip = ({ models, systems, need }) => ({ models, systems: systems.map(({ id, name }) => ({ id, name })), ...(need ? { need } : {}) });

/** The models and the systems a new virtual device can use, and `need` (the tool to install) when there is nothing to create from. */
export async function virtualDeviceChoices(platform, tools = realTools) {
  requireCondition(platform === 'android' || platform === 'ios', 'UNSUPPORTED_PROFILE');
  return strip(platform === 'android' ? await androidChoices(tools) : await simulatorChoices(tools));
}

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
