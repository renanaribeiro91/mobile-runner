import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { inside } from '../../../../../shared/files/paths/owned-paths.mjs';
import { dataDir } from '../../../../../shared/files/paths/paths.mjs';
import { matchesPartial, newestFirst, parseEngine, parseVersion, satisfiesRange, selectNodeVersion } from '../../../domain/node-version.mjs';
import { EXACT_VERSION } from '../../../domain/node-version.constants.mjs';
import { caFile } from '../../environment/certificates/corporate-ca.mjs';
import { installedNodes } from '../installed/installed-nodes.mjs';
import { cachedIndex } from '../download/node-index.mjs';
import { VERSION_FILES } from './resolve-node.constants.mjs';

const readOptional = file => readFile(file, 'utf8').catch(error => { if (error.code !== 'ENOENT') throw error; });
const missing = version => new RunnerError('NODE_RUNTIME_MISSING', { version });

/** The Node the project asks for. A version fixed by the project contract is the explicit declaration: it wins over .nvmrc and engines. */
async function requestedNode(workspace, source) {
  if (source?.kind === 'fixed') return { version: source.version };
  const file = Object.hasOwn(VERSION_FILES, source?.kind ?? '') ? VERSION_FILES[source.kind] : '.nvmrc';
  const declared = file && await readOptional(path.join(workspace, file));
  if (typeof declared === 'string') return { version: declared.trim() };
  const engine = JSON.parse(await readOptional(path.join(workspace, 'package.json')) ?? 'null')?.engines?.node;
  return engine === undefined ? { version: source?.version } : parseEngine(engine);
}

/** Nothing installed satisfies the range: the newest published release that does (LTS first), so the Runner installs it. */
function newestPublished(index, satisfies) {
  const offered = (Array.isArray(index) ? index : []).filter(entry => /^v/.test(entry.version ?? '') && EXACT_VERSION.test(entry.version) && satisfies(entry.version));
  const versions = entries => newestFirst(entries.map(entry => entry.version.slice(1)));
  return versions(offered.filter(entry => entry.lts))[0] ?? versions(offered)[0];
}

/** The Node this project runs with, already installed; when there is none, the error names the version to install. */
export async function resolveNode(workspace, manifest, { runtimeDir = path.join(dataDir, 'runtimes'), env = process.env, corporateCaFile, indexProvider = cachedIndex } = {}) {
  requireCondition(inside(path.resolve(dataDir), path.resolve(runtimeDir)), 'NODE_VERSION_UNRESOLVED');
  const { operator, version } = await requestedNode(workspace, manifest.nodeVersionSource);
  const wanted = parseVersion(version), asked = `${operator ?? ''}${version.trim()}`;
  const installed = await installedNodes(runtimeDir, env);
  if (!operator && wanted.patch !== undefined) {
    const exact = selectNodeVersion(version, null), runtime = await installed.open(exact);
    if (!runtime) throw missing(exact);
    return runtime;
  }
  // The newest working installed match, so plan and start pick the same runtime whether or not the published
  // index is cached; the index only names what to install when nothing local works.
  const satisfies = operator ? satisfiesRange(operator, version) : matchesPartial(wanted);
  const runtime = await installed.first(newestFirst(installed.versions.filter(satisfies)));
  if (runtime) return runtime;
  let index;
  try { index = await indexProvider(runtimeDir, env, corporateCaFile ?? await caFile()); }
  catch { throw missing(asked); }
  throw missing(operator ? newestPublished(index, satisfies) ?? asked : selectNodeVersion(version, index));
}
