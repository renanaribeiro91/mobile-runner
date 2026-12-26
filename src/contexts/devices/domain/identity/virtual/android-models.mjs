import { CREATED_AVD, RELEASES, IMAGE_TAGS } from './virtual-devices.constants.mjs';
import { familyRank, natural } from './model-order.mjs';

/** @typedef {import('./model-order.mjs').DeviceModel} DeviceModel */
/** @typedef {import('./model-order.mjs').DeviceSystem} DeviceSystem */

export const isCreatedAvd = (/** @type {unknown} */ name) => typeof name === 'string' && CREATED_AVD.test(name);

/** @param {string} text */
const familyOfAndroid = text => /tablet|^pixel c$/i.test(text) ? 'Tablets'
  : /fold|rollable/i.test(text) ? 'Dobráveis'
    : /^pixel/i.test(text) ? 'Pixel'
      : 'Genéricos';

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
    || (['Pixel', 'Tablets'].includes(a.family) ? generation(b.name) - generation(a.name) : 0)
    || natural(a.name, b.name));
}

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
