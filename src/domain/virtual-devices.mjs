// @ts-check
/**
 * The virtual devices a person can create: the models and systems the Android and Apple tools offer, how the Runner names what it creates,
 * and how it tells its own devices from the person's. No IO: the tools' output comes in as text.
 * @typedef {{ id: string, name: string, family: string, size?: string, systems?: string[] }} DeviceModel
 * @typedef {{ id: string, name: string }} DeviceSystem
 */

const FAMILIES = ['Pixel', 'Tablets', 'Dobráveis', 'Nexus', 'Genéricos', 'iPhone', 'iPad', 'iPod'];
const familyRank = (/** @type {string} */ family) => FAMILIES.indexOf(family);
const natural = (/** @type {string} */ a, /** @type {string} */ b) => a.localeCompare(b, 'en', { numeric: true });

/** An Android virtual device made here is `mobile-runner-<model>-api<level>[-play][-<n>]`; `mobile-runner-<level>` is the one the installer makes and is not matched. */
const CREATED_AVD = /^mobile-runner-[a-z0-9_]+-api[0-9_]+(?:-play)?(?:-\d+)?$/;
export const isCreatedAvd = (/** @type {unknown} */ name) => typeof name === 'string' && CREATED_AVD.test(name);

const SIMULATOR_PREFIX = 'Mobile Runner - ';
export const isCreatedSimulator = (/** @type {unknown} */ name) => typeof name === 'string' && name.startsWith(SIMULATOR_PREFIX);

/** @param {string} text */
const familyOfAndroid = text => /tablet|^nexus (7|9|10)\b|^pixel c$/i.test(text) ? 'Tablets'
  : /fold|rollable/i.test(text) ? 'Dobráveis'
    : /^pixel/i.test(text) ? 'Pixel'
      : /^(galaxy )?nexus/i.test(text) ? 'Nexus' : 'Genéricos';

/** The release number in a model's name ("Pixel 10 Pro" is 10, the first "Pixel" is 1): newer first. @param {string} name */
const generation = name => Number(/(\d+)/.exec(name)?.[1] ?? 1);

/**
 * The hardware profiles `avdmanager list device` offers that run an app (phones, tablets, foldables): watches, TVs, cars and the like carry a Tag line and are left out.
 * @param {string} text @returns {DeviceModel[]}
 */
export function parseAvdModels(text) {
  const models = [];
  for (const block of text.split(/^-{3,}\s*$/m)) {
    const id = /^id:\s*\d+ or "(.+)"\s*$/m.exec(block)?.[1];
    const name = /^\s*Name:\s*(.+?)\s*$/m.exec(block)?.[1];
    if (!id || !name || /^\s*Tag\s*:/m.test(block)) continue;
    models.push({ id, name, family: familyOfAndroid(name) });
  }
  return models.sort((a, b) => familyRank(a.family) - familyRank(b.family)
    || (['Pixel', 'Nexus', 'Tablets'].includes(a.family) ? generation(b.name) - generation(a.name) : 0)
    || natural(a.name, b.name));
}

const RELEASES = { 37: '17', 36: '16', 35: '15', 34: '14', 33: '13', 32: '12L', 31: '12', 30: '11', 29: '10', 28: '9', 27: '8.1', 26: '8.0', 25: '7.1', 24: '7.0', 23: '6.0', 22: '5.1', 21: '5.0' };
const IMAGE_TAGS = { google_apis: 'Google APIs', google_apis_playstore: 'Google Play' };

/**
 * The system images installed in an SDK, from the package ids sdkmanager uses (`system-images;android-35;google_apis;arm64-v8a`), for the host's processor only.
 * @param {string[]} packages @param {string} abi @returns {(DeviceSystem & { api: string, tag: string })[]}
 */
export function parseSystemImages(packages, abi) {
  const found = [];
  for (const id of packages) {
    const [kind, level, tag, imageAbi] = id.split(';');
    const api = /^android-(\d+(?:\.\d+)?)$/.exec(level ?? '')?.[1];
    if (kind !== 'system-images' || !api || imageAbi !== abi || !Object.hasOwn(IMAGE_TAGS, tag)) continue;
    const release = /** @type {Record<string, string>} */ (RELEASES)[api];
    found.push({ id, api, tag, name: `${release ? `Android ${release}` : 'Android'} (API ${api}) · ${/** @type {Record<string, string>} */ (IMAGE_TAGS)[tag]}` });
  }
  return found.sort((a, b) => Number(b.api) - Number(a.api) || natural(a.tag, b.tag));
}

/** @param {string} id */
const slug = id => id.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

/**
 * The name of a new Android virtual device: the model and the system, and a number when a device with that name exists.
 * @param {{ model: string, api: string, tag: string }} choice @param {Iterable<string>} taken
 */
export function androidDeviceName({ model, api, tag }, taken) {
  const used = new Set(taken);
  const base = `mobile-runner-${slug(model)}-api${api.replace('.', '_')}${tag === 'google_apis_playstore' ? '-play' : ''}`;
  let name = base;
  for (let count = 2; used.has(name); count += 1) name = `${base}-${count}`;
  return name;
}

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
