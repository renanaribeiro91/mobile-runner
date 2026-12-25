import { environmentId } from '../../domain/draft-environments.mjs';

const CONFIG_FILES = ['webpack.config.js', 'webpack.config.cjs', 'webpack.config.mjs', 'webpack.config.ts', 'federation.config.js', 'federation.config.mjs', 'federation.config.json'];
const MANIFEST_FILES = ['federation.manifest.json', 'src/assets/federation.manifest.json', 'public/federation.manifest.json', 'public/assets/federation.manifest.json'];
const FEDERATION = /ModuleFederationPlugin|withModuleFederationPlugin|withNativeFederation|withFederation/;
const EXPOSES = /\bexposes\s*:/;
const LOADS_REMOTES = /\bremotes\s*:|loadRemoteModule\(/;
const MAX_REMOTE_INPUTS = 16;

/** Names of the remotes the app loads: a `remotes` map, `loadRemoteModule` calls, or a federation manifest. */
async function consumedRemoteNames(config, readText) {
  const names = new Set();
  for (const [, body] of config.matchAll(/\bremotes\s*:\s*\{([^}]*)\}/g)) for (const [, key] of body.matchAll(/(?:^|,)\s*['"]?([A-Za-z_$][\w$-]*)['"]?\s*:/g)) names.add(key);
  for (const [, name] of config.matchAll(/loadRemoteModule\(\s*(?:\{[^}]*?remoteName\s*:\s*)?['"]([\w$-]+)['"]/g)) names.add(name);
  for (const file of MANIFEST_FILES) {
    try { for (const key of Object.keys(JSON.parse(await readText(file) ?? 'null') ?? {})) if (/^[A-Za-z_$][\w$-]*$/.test(key)) names.add(key); } catch { /* not a manifest */ }
  }
  return [...names].slice(0, MAX_REMOTE_INPUTS);
}

const requirement = name => name
  ? { name: `remote:${environmentId(name) ?? 'nome'}`, variable: `MFE_${name.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_URL` }
  : { name: 'remote:nome', variable: 'REMOTE_URL' };

/** What the project offers to other apps and loads from them, when it uses module federation. */
export async function draftFederation(app, readText, notes) {
  const config = (await Promise.all(CONFIG_FILES.map(readText))).find(text => text && FEDERATION.test(text));
  if (!config) return {};
  const draft = {}, exposes = EXPOSES.test(config);
  if (exposes) {
    draft.provides = { name: `remote:${environmentId(app.packageName ?? app.name) ?? 'app'}`, path: '/remoteEntry.js' };
    notes.push('Expõe módulos (federation): confira o nome e o caminho do remoteEntry em provides.');
  }
  const consumed = await consumedRemoteNames(config, readText);
  if (consumed.length || LOADS_REMOTES.test(config) || !exposes) {
    draft.requires = (consumed.length ? consumed : [null]).map(requirement).filter((item, index, all) => all.findIndex(other => other.name === item.name) === index);
    notes.push('Consome remotes (federation): confira o nome de cada item de requires com o provides do remote e faça o app ler a variável (o nome pode ser o que o projeto já usa).');
  }
  return draft;
}
