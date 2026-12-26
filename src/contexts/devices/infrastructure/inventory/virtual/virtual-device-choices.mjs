import { toolFailure } from '../../../../../shared/process/failures/tool-failure.mjs';
import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { parseAvdModels, parseSystemImages } from '../../../domain/identity/virtual/android-models.mjs';
import { parseSimulatorChoices, screenSize } from '../../../domain/identity/virtual/simulator-models.mjs';
import { realTools } from './virtual-device-tools.mjs';

/** The models and systems Android offers: the systems installed in an SDK that can also run and manage them, and the models of the first SDK that has the tools. */
export async function androidChoices(tools) {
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

export async function simulatorChoices(tools) {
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
