// @ts-check
import { mkdir, readdir, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { inside } from '../../../../shared/files/paths/owned-paths.mjs';
import { EMPTY_CONFIG, MAIN_MANIFEST, RUNNER_CONFIG, RUNNER_ROOTS, SOURCES } from './android-network.constants.mjs';

const read = (/** @type {string} */ file) => readFile(file, 'utf8').catch(() => '');
const folders = async (/** @type {string} */ dir) => (await readdir(dir, { withFileTypes: true }).catch(() => [])).filter(entry => entry.isDirectory()).map(entry => entry.name);

/** Adds inside the root of a network configuration, written open or closed in itself. */
const within = (/** @type {string} */ text, /** @type {string} */ added) => /<\/network-security-config>/.test(text)
  ? text.replace(/<\/network-security-config>/, () => `  ${added}\n</network-security-config>`)
  : text.replace(/<network-security-config([^>]*?)\/>/, (_, attributes) => `<network-security-config${attributes}>\n  ${added}\n</network-security-config>`);

/**
 * The app also accepts these authorities, wherever the configuration says which ones it accepts; what it accepts already stays, and the certificate is still checked.
 * In the main part, not in the one for debug: a project may compile even its debug app as not debuggable, and Android would skip that part.
 */
function trusting(/** @type {string} */ text) {
  if (text.includes(`@raw/${RUNNER_ROOTS}`)) return text;
  const ours = `<certificates src="@raw/${RUNNER_ROOTS}" overridePins="true" />`, anchors = `<trust-anchors><certificates src="system" />${ours}</trust-anchors>`;
  const told = text.replace(/<trust-anchors\s*(\/?)>/g, (_, empty) => `<trust-anchors>${ours}${empty && '</trust-anchors>'}`);
  const base = /<base-config\b[^>]*?(?:\/>|>[\s\S]*?<\/base-config>)/.exec(told)?.[0];
  if (!base) return within(told, `<base-config>${anchors}</base-config>`);
  if (base.includes('<trust-anchors>')) return told;
  return told.replace(base, () => base.endsWith('/>') ? base.replace(/\s*\/>$/, `>${anchors}</base-config>`) : base.replace('</base-config>', () => `${anchors}</base-config>`));
}

function allowingHttp(/** @type {string} */ text) {
  const base = /<base-config\b[^>]*>/.exec(text)?.[0];
  if (!base) return within(text, '<base-config cleartextTrafficPermitted="true" />');
  return text.replace(base, () => /cleartextTrafficPermitted\s*=/.test(base) ? base.replace(/(cleartextTrafficPermitted\s*=\s*)(["'])[^"']*\2/, '$1"true"') : base.replace('<base-config', '<base-config cleartextTrafficPermitted="true"'));
}

/** The network configurations the app's manifests name, in every source set and screen or language folder: a brand may have its own. @param {string} work */
async function ownConfigs(work) {
  const root = path.join(work, SOURCES), sets = await folders(root), files = [];
  const names = new Set((await Promise.all(sets.map(set => read(path.join(root, set, 'AndroidManifest.xml'))))).flatMap(text => [...text.matchAll(/android:networkSecurityConfig\s*=\s*["']@xml\/([\w.]+)["']/g)].map(match => match[1])));
  for (const set of sets) for (const folder of await folders(path.join(root, set, 'res'))) {
    if (/^xml(-|$)/.test(folder)) for (const name of names) files.push(path.join(root, set, 'res', folder, `${name}.xml`));
  }
  return { named: names.size > 0, files };
}

/** @param {string} work @param {string[]} files @param {(text: string) => string} change */
async function rewrite(work, files, change) {
  const root = await realpath(work);
  for (const file of files) {
    const text = await read(file), next = change(text);
    // A link to somewhere else may be the person's own file.
    if (text && next !== text && inside(root, await realpath(file))) await writeFile(file, next);
  }
}

/** The app's own configuration wins over the one a library brings, which would stop the merge of the manifests. */
function naming(/** @type {string} */ manifest) {
  const attribute = 'android:networkSecurityConfig', replace = /(\btools:replace\s*=\s*)(["'])([^"']*)\2/;
  const head = /<application\b[^>]*>/.exec(manifest)?.[0] ?? '', named = `<application ${attribute}="@xml/${RUNNER_CONFIG}"`;
  const next = replace.test(head) ? head.replace(replace, `$1$2$3,${attribute}$2`).replace('<application', named) : head.replace('<application', `${named} tools:replace="${attribute}"`);
  const text = manifest.replace(head, () => next);
  return /xmlns:tools\s*=/.test(text) ? text : text.replace(/<manifest\b/, '<manifest xmlns:tools="http://schemas.android.com/tools"');
}

/** The app of the copy may use plain http, whoever decides it: the manifest or, when there is one, the network configuration, which Android follows instead. @param {string} work */
export async function allowHttp(work) {
  await rewrite(work, [path.join(work, MAIN_MANIFEST)], text => /android:usesCleartextTraffic\s*=/.test(text)
    ? text.replace(/(android:usesCleartextTraffic\s*=\s*)(["'])[^"']*\2/, '$1"true"') : text.replace('<application', '<application android:usesCleartextTraffic="true"'));
  await rewrite(work, (await ownConfigs(work)).files, allowingHttp);
}

/**
 * The app of the copy accepts the authorities in `pem` besides the ones of Android, in the page and in the native code alike. The check of the certificate stays on.
 * @param {string} work @param {string} pem @returns {Promise<boolean>} whether the app has it now
 */
export async function trustRoots(work, pem) {
  const root = await realpath(work), manifest = path.join(work, MAIN_MANIFEST), text = await read(manifest);
  if (!/<application\b/.test(text) || !inside(root, await realpath(manifest))) return false;
  const resources = path.join(path.dirname(manifest), 'res');
  await Promise.all(['raw', 'xml'].map(folder => mkdir(path.join(resources, folder), { recursive: true })));
  if (!inside(root, await realpath(path.join(resources, 'raw'))) || !inside(root, await realpath(path.join(resources, 'xml')))) return false;
  await writeFile(path.join(resources, 'raw', `${RUNNER_ROOTS}.pem`), pem);
  const own = await ownConfigs(work);
  if (own.named) { await rewrite(work, own.files, trusting); return true; }
  const http = /android:usesCleartextTraffic\s*=\s*["']true["']/.test(text);
  await writeFile(path.join(resources, 'xml', `${RUNNER_CONFIG}.xml`), trusting(http ? allowingHttp(EMPTY_CONFIG) : EMPTY_CONFIG));
  await writeFile(manifest, naming(text));
  return true;
}
