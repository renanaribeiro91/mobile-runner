import { SIMULATOR_PREFIX } from './virtual-devices.constants.mjs';
import { familyRank, natural } from './model-order.mjs';

/** @typedef {import('./model-order.mjs').DeviceModel} DeviceModel */
/** @typedef {import('./model-order.mjs').DeviceSystem} DeviceSystem */

export const isCreatedSimulator = (/** @type {unknown} */ name) => typeof name === 'string' && name.startsWith(SIMULATOR_PREFIX);

/**
 * The name of a new Simulator: the model, marked as the Runner's, and a number when one with that name exists on that system.
 * @param {string} model @param {Iterable<string>} taken
 */
export function simulatorDeviceName(model, taken) {
  const used = new Set(taken);
  const base = `${SIMULATOR_PREFIX}${model}`;
  let name = base;
  for (let count = 2; used.has(name); count += 1) name = `${base} ${count}`;
  return name;
}

/** The screen of a device type in points, from the pixels and scale its profile gives. @param {{ mainScreenWidth?: number, mainScreenHeight?: number, mainScreenScale?: number } | null | undefined} profile */
export function screenSize(profile) {
  const { mainScreenWidth: width, mainScreenHeight: height, mainScreenScale: scale } = profile ?? {};
  return width && height && scale ? `${Math.round(width / scale)} × ${Math.round(height / scale)}` : undefined;
}

/**
 * What `simctl list devicetypes -j` and `simctl list runtimes -j` offer: the iOS systems installed and, for each model, the systems it runs on.
 * @param {{ devicetypes?: any[] }} types @param {{ runtimes?: any[] }} runtimes @param {Record<string, string | undefined>} sizes screen size by device type id
 * @returns {{ models: DeviceModel[], systems: DeviceSystem[] }}
 */
export function parseSimulatorChoices(types, runtimes, sizes = {}) {
  const usable = (runtimes.runtimes ?? []).filter(runtime => runtime.isAvailable && runtime.platform === 'iOS' && typeof runtime.identifier === 'string')
    .sort((a, b) => natural(String(b.version), String(a.version)));
  const systems = usable.map(runtime => ({ id: runtime.identifier, name: `iOS ${runtime.version}` }));
  const supported = new Map(usable.map(runtime => [runtime.identifier, new Set((runtime.supportedDeviceTypes ?? []).map((/** @type {any} */ type) => type.identifier))]));
  const models = [];
  for (const type of types.devicetypes ?? []) {
    const runs = usable.filter(runtime => supported.get(runtime.identifier)?.has(type.identifier)).map(runtime => runtime.identifier);
    if (!runs.length || typeof type.name !== 'string') continue;
    const family = /^iPod/.test(type.name) ? 'iPod' : type.productFamily === 'iPad' ? 'iPad' : 'iPhone';
    models.push({ id: type.identifier, name: type.name, family, ...(sizes[type.identifier] ? { size: sizes[type.identifier] } : {}), systems: runs, order: Number(type.minRuntimeVersion) || 0 });
  }
  // The list already comes newest first inside a family; the minimum system version keeps that when the order of the tool changes.
  models.sort((a, b) => familyRank(a.family) - familyRank(b.family) || b.order - a.order);
  return { models: models.map(({ order, ...model }) => model), systems };
}
