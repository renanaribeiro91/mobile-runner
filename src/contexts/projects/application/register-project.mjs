// @ts-check
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../shared/domain/errors.mjs';
import { isStageName, suggestStages } from '../../../shared/domain/stage.mjs';
import { ownedPath } from '../../../shared/files/owned-paths.mjs';
import { dataDir } from '../../../shared/files/paths.mjs';
import { removeTree, rename } from '../../../shared/files/raw-fs.mjs';
import { exec } from '../../../shared/process/child.mjs';
import { resolveBinary } from '../../../shared/process/resolve-binary.mjs';
import { declaredPlatforms } from '../domain/project-run.mjs';
import { mutateCatalog } from '../infrastructure/catalog-file.mjs';
import { loadRepositoryManifest } from '../infrastructure/config-contracts.mjs';
import { gitText, gitTree } from '../infrastructure/inspection/git.mjs';
import { listRepositories } from './catalog.mjs';
import { packageLayoutProblem } from '../domain/package-layout.mjs';
import { inspectRepositoryPath } from './inspect-projects.mjs';

/**
 * `nodeVersion` is the major/minor the user chose when nothing in the project declares one; it is kept in the
 * Runner's own manifest (checkouts are read-only), never written to the repository.
 *
 * @param {{ nodeVersion?: string }} [options]
 */
export async function addRepository(checkoutPath, root = dataDir, appName = undefined, options = {}) {
  const { nodeVersion } = options;
  requireCondition(typeof checkoutPath === 'string' && path.isAbsolute(checkoutPath), 'ADAPTER_NOT_INSTALLED');
  let checkout;
  try {
    checkout = await realpath(checkoutPath);
    const git = await resolveBinary('git');
    const options = { timeout: 20000, maxBuffer: 1024 * 1024, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' } };
    const top = (await exec(git, ['-C', checkout, 'rev-parse', '--show-toplevel'], options)).stdout.trim();
    requireCondition(await realpath(top) === checkout, 'ADAPTER_NOT_INSTALLED');
  } catch (error) { if (error instanceof RunnerError) throw error; throw new RunnerError('ADAPTER_NOT_INSTALLED'); }
  return addInspectedRepository(checkout, root, appName, nodeVersion);
}

/**
 * Native platforms the inspection proved: a Capacitor project with android/ or ios/ runs there without
 * hand-editing. An environment named like an Android flavor builds that flavor; any other is chosen in
 * the native profile (the build asks for it).
 */
export function nativePlatforms(app, stages, declared = []) {
  // AD-15: quando o projeto declara os scripts do build nativo, eles mesmos geram a pasta `android/`
  // (ela pode não estar versionada). Os scripts do projeto rodam antes do Gradle, que lê o projeto gerado.
  const generatedAndroid = declared.includes('android');
  const android = app.capabilities.android === 'STRUCTURE_VERIFIED' && app.native?.android;
  const ios = app.capabilities.ios === 'STRUCTURE_VERIFIED' && app.native?.ios;
  const flavored = android ? Object.keys(stages).filter(stage => android.flavors.some(flavor => flavor.name === stage)) : [];
  const flavorOf = stage => android.flavors.find(flavor => flavor.name === stage).name;
  return {
    web: {},
    android: android || generatedAndroid ? {
      projectDir: 'android',
      ...(flavored.length ? {
        flavorByStage: Object.fromEntries(flavored.map(stage => [stage, flavorOf(stage)])),
      } : {}),
    } : null,
    // Basta o projeto/workspace do Xcode existir: o scheme só entra quando o repositório versiona um único
    // compartilhado. Sem ele o build usa o scheme escolhido no ambiente ou "App", que é o caso de todo
    // projeto Capacitor que não versiona `xcshareddata` — antes isso deixava o iOS como não suportado.
    ios: ios?.container
      ? { workspace: ios.container, ...(ios.schemes.length === 1 ? { scheme: ios.schemes[0] } : {}) } : null,
  };
}

async function inspectedPort(checkout, sha, app) {
  const tree = await gitTree(checkout, sha);
  const json = async name => {
    const file = path.posix.join(app.packageRoot, name);
    if (!tree.files.has(file)) return {};
    try { return JSON.parse(await gitText(checkout, sha, tree, file)); }
    catch (error) { if (error instanceof SyntaxError) return {}; throw error; }
  };
  const [angular, ionic, pkg] = await Promise.all(['angular.json', 'ionic.config.json', 'package.json'].map(json));
  const project = angular.projects?.[app.name];
  const serve = (project?.targets ?? project?.architect)?.serve;
  const script = pkg.scripts?.start;
  const scriptPort = typeof script === 'string' ? /(?:^|\s)--port(?:=|\s+)(\d+)(?=\s|$)/.exec(script)?.[1] : null;
  const candidates = [scriptPort && Number(scriptPort), serve?.options?.port, ionic?.serve?.port, ionic?.port];
  return candidates.find(port => Number.isInteger(port) && port >= 1024 && port <= 65535) ?? (app.kind === 'ionic' ? 8100 : 4200);
}

/**
 * Replaces the environments of a project registered from a folder (bundled projects are read-only).
 * Flavor maps keep only environments that still exist; the result passes the same schema before it
 * replaces the saved manifest.
 */
export async function setRepositoryStages(id, stages, root = dataDir) {
  const entries = Object.entries(stages ?? {});
  requireCondition(entries.length >= 1 && entries.length <= 12 && entries.every(([name, stage]) => isStageName(name) && stage && typeof stage === 'object' &&
    Object.keys(stage).every(key => key === 'angularConfiguration') &&
    (stage.angularConfiguration === null || (typeof stage.angularConfiguration === 'string' && /^[A-Za-z0-9_.-]{1,60}$/.test(stage.angularConfiguration)))), 'CONFIG_INVALID');
  const manifest = await loadRepositoryManifest(id, root);
  requireCondition(manifest.kind === 'app', 'MANIFEST_READ_ONLY');
  const next = { ...manifest, stages: Object.fromEntries(entries.map(([name, stage]) => [name, { angularConfiguration: stage.angularConfiguration }])) };
  const android = manifest.platforms.android;
  if (android?.flavorByStage) {
    const keep = map => Object.fromEntries(Object.entries(map ?? {}).filter(([name]) => Object.hasOwn(next.stages, name)));
    const { flavorByStage, ...rest } = android;
    next.platforms = { ...manifest.platforms, android: Object.keys(keep(flavorByStage)).length
      ? { ...rest, flavorByStage: keep(flavorByStage) } : rest };
  }
  const contractFile = await ownedPath(root, `projects/${id}/config.json`, { existing: true });
  const contract = { ...JSON.parse(await readFile(contractFile, 'utf8')), stageProfiles: Object.keys(next.stages) };
  const manifestFile = await ownedPath(root, `projects/${id}/manifest.json`, { existing: true });
  const previous = await readFile(manifestFile, 'utf8');
  const replace = async (file, text) => { const temporary = `${file}.${randomUUID()}.tmp`; await writeFile(temporary, text, { mode: 0o600, flag: 'wx' }); await rename(temporary, file); };
  await replace(manifestFile, JSON.stringify(next));
  try { await loadRepositoryManifest(id, root); }
  catch (error) { await replace(manifestFile, previous); throw error; }
  await replace(contractFile, JSON.stringify(contract));
  return { id, stages: next.stages };
}

async function addInspectedRepository(checkout, root, appName, chosenNode) {
  requireCondition(!(await listRepositories(root)).some(entry => entry.workingCopy === checkout), 'REPOSITORY_ALREADY_REGISTERED');
  const inspected = await inspectRepositoryPath(checkout);
  requireCondition(inspected.apps.length === 1 || typeof appName === 'string', 'MULTI_APP_SELECTION_REQUIRED');
  const selected = appName ? inspected.apps.filter(item => item.name === appName) : inspected.apps;
  requireCondition(selected.length <= 1, 'MULTI_APP_SELECTION_REQUIRED');
  const app = selected[0];
  requireCondition(app, 'ADAPTER_NOT_INSTALLED');
  requireCondition(app.capabilities.web === 'STRUCTURE_VERIFIED', 'PROJECT_WEB_UNSUPPORTED');
  const layoutProblem = packageLayoutProblem(inspected, app);
  requireCondition(!layoutProblem, 'PACKAGE_LAYOUT_UNSUPPORTED', { reason: layoutProblem });
  const nodeVersionFile = ['.nvmrc', '.node-version'].find(name => app.evidence.some(fact => fact.relativePath === path.posix.join(app.packageRoot, name)));
  const slug = app.packageName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 55);
  requireCondition(slug.length > 0, 'ADAPTER_NOT_INSTALLED');
  const id = `local.${slug}-${createHash('sha256').update(`${checkout}\0${app.name}`).digest('hex').slice(0, 12)}`;
  const previous = (await listRepositories(root)).find(entry => entry.id === id);
  if (previous) { requireCondition(previous.checkoutPath === checkout, 'REPOSITORY_ALREADY_REGISTERED'); return previous; }
  const { PROJECT_CONTRACT_FILE, parseProjectContract } = await import('./project-contract.mjs');
  // A detached checkout has no branch: the commit stands in until the person picks one.
  const defaultBranch = await exec(await resolveBinary('git'), ['-C', checkout, 'symbolic-ref', '--short', 'HEAD'], { timeout: 20000 }).then(({ stdout }) => stdout.trim(), () => inspected.repoSha);
  const tree = await gitTree(checkout, inspected.repoSha);
  const contractPath = path.posix.join(app.packageRoot, PROJECT_CONTRACT_FILE);
  const projectContract = tree.files.has(contractPath) ? parseProjectContract(await gitText(checkout, inspected.repoSha, tree, contractPath)) : null;
  // The contract's "node" counts as a declaration, like .nvmrc/.node-version or engines.node.
  let fixedNode = null;
  if (!(projectContract?.node || nodeVersionFile || app.nodeEngine)) {
    const { discoverNodeVersion, NODE_DECLARERS } = await import('./discover-node-version.mjs');
    const found = await discoverNodeVersion(file => tree.files.has(file) ? gitText(checkout, inspected.repoSha, tree, file, { maxBytes: 256 * 1024 }) : null,
      { packageRoot: app.packageRoot, files: [...tree.files.keys()] });
    fixedNode = found?.version ?? chosenNode;
    requireCondition(typeof fixedNode === 'string' && /^\d+(\.\d+){0,2}$/.test(fixedNode), 'NODE_VERSION_UNDECLARED', { searched: NODE_DECLARERS });
  }
  const stages = projectContract
    ? Object.fromEntries(Object.keys(projectContract.environments).map(name => [name, { angularConfiguration: null }]))
    : suggestStages({ flavors: (app.native?.android?.flavors ?? []).map(flavor => flavor.name), angularConfigurations: /** @type {{ angularConfigurations?: string[] }} */ (app).angularConfigurations ?? [] });
  const manifest = { schemaVersion: 4, id, repositoryPackageName: app.packageName, kind: 'app',
    // The folder is how people name a project; the app name only disambiguates multi-app workspaces.
    displayName: (path.basename(checkout).length >= 3 ? `${path.basename(checkout)}${inspected.apps.length > 1 ? ` · ${app.name}` : ''}` : `${app.name} (${app.kind})`).slice(0, 90), adapterId: app.kind === 'ionic' ? 'ionic-app-web' : 'angular-app-web',
    inspectedSha: inspected.repoSha, projectRoot: app.projectRoot, packageRoot: app.packageRoot, defaultBranch, nodeVersionSource: fixedNode ? { kind: 'fixed', version: fixedNode } : { kind: nodeVersionFile === '.nvmrc' ? 'nvmrc' : nodeVersionFile === '.node-version' ? 'node-version' : 'engine' },
    angularProject: app.name, serveTarget: 'serve', buildTarget: 'build',
    devServer: { port: await inspectedPort(checkout, inspected.repoSha, app), servePath: null },
    stages, variants: Object.keys(projectContract?.variants ?? {}), platforms: nativePlatforms(app, stages, declaredPlatforms(projectContract)),
    configurationContractRef: 'config.json', nativeMaterialization: null,
    evidence: app.evidence.map(fact => fact.relativePath) };
  const contract = { schemaVersion: 4, repositoryId: id, status: 'AUDIT_CANDIDATE',
    sourceRef: { ref: 'HEAD', commit: inspected.repoSha }, stageProfiles: Object.keys(stages), fieldDefinitions: [],
    auditEvidence: app.evidence.map(fact => fact.relativePath) };
  const entry = { id, checkoutPath: checkout, defaultBranch, addedAt: new Date().toISOString(),
    sourceGraph: inspected.sourceGraph };
  await mkdir(root, { recursive: true, mode: 0o700 });
  await mkdir(await ownedPath(root, 'projects'), { recursive: true, mode: 0o700 });
  const projectDirectory = await ownedPath(root, `projects/${id}`);
  try {
    await mkdir(projectDirectory, { recursive: false, mode: 0o700 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const saved = await loadRepositoryManifest(id, root);
    requireCondition(saved.inspectedSha === inspected.repoSha && saved.repositoryPackageName === app.packageName &&
      saved.angularProject === app.name && saved.projectRoot === app.projectRoot &&
      (saved.packageRoot ?? '.') === app.packageRoot, 'CONTRACT_DRIFT');
    return mutateCatalog(root, entries => {
      requireCondition(!entries.some(entry => entry.id === id), 'REPOSITORY_ALREADY_REGISTERED');
      entries.push(entry); return entry;
    });
  }
  try {
    await writeFile(await ownedPath(root, `projects/${id}/manifest.json`), JSON.stringify(manifest), { flag: 'wx', mode: 0o600 });
    await writeFile(await ownedPath(root, `projects/${id}/config.json`), JSON.stringify(contract), { flag: 'wx', mode: 0o600 });
    // Validation goes through the same schema as bundled manifests.
    await loadRepositoryManifest(id, root);
    return await mutateCatalog(root, entries => {
      requireCondition(!entries.some(entry => entry.id === id), 'REPOSITORY_ALREADY_REGISTERED');
      entries.push(entry); return entry;
    });
  } catch (error) {
    await removeTree(projectDirectory);
    throw error;
  }
}
