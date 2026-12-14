// @ts-check
import { isStageName, suggestStages } from '../domain/stage.mjs';
import { access, readFile, readdir, realpath, mkdir, open, rename, unlink, writeFile } from 'node:fs/promises';
import { execFile } from '../infrastructure/process/child.mjs';
import { promisify } from 'node:util';
import { randomUUID, createHash } from 'node:crypto';
import path from 'node:path';
import { dataDir } from '../infrastructure/paths.mjs';
import { RunnerError, requireCondition } from '../domain/errors.mjs';
import { loadRepositoryManifest } from '../infrastructure/config-contracts.mjs';
import { resolveBinary } from '../infrastructure/process/resolve-binary.mjs';
import { ownedPath } from '../infrastructure/security/paths.mjs';
import { createWorkingCopy } from '../infrastructure/working-copy.mjs';
import { inspectRepositoryPath, packageLayoutProblem } from './inspect-projects.mjs';
import { gitTree, gitText } from '../infrastructure/inspection/git.mjs';
import { declaredPlatforms } from '../domain/project-run.mjs';
import { removeTree } from '../infrastructure/raw-fs.mjs';
import { withFileLock } from '../infrastructure/toolchain-locks.mjs';

const exec = promisify(execFile);
const validSourceGraph = graph => graph === undefined || (
  graph?.connection?.kind === 'local-git' &&
  /^[a-f0-9]{40,64}$/.test(graph.repository?.sha ?? '') &&
  Array.isArray(graph.repository?.projects) && graph.repository.projects.length > 0 &&
  graph.repository.projects.length <= 32 && graph.repository.projects.every(project =>
    typeof project?.root === 'string' && Array.isArray(project.apps) &&
    project.apps.length > 0 && project.apps.length <= 32 && project.apps.every(app =>
      typeof app?.name === 'string' && typeof app.root === 'string' &&
      (app.evidence === undefined || (Array.isArray(app.evidence) && app.evidence.length <= 32 &&
        app.evidence.every(fact => typeof fact?.path === 'string' &&
          fact.path.length > 0 && !path.posix.isAbsolute(fact.path) &&
          fact.path.split('/').every(part => part && part !== '.' && part !== '..') &&
          /^[a-f0-9]{64}$/.test(fact.sha256 ?? ''))))))
);

async function readCatalog(root) {
  let catalog;
  try { catalog = JSON.parse(await readFile(path.join(root, 'catalog.json'), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return []; throw new RunnerError('MANIFEST_INVALID'); }
  requireCondition(catalog?.schemaVersion === 1 && Array.isArray(catalog.repositories), 'MANIFEST_INVALID');
  const KNOWN = ['id', 'checkoutPath', 'defaultBranch', 'addedAt', 'sourceGraph', 'workingCopy'];
  const usable = [];
  // An entry this version cannot read is left out and unknown fields are ignored: the rest of the catalog still works.
  for (const entry of catalog.repositories) {
    const repository = entry && typeof entry === 'object' ? Object.fromEntries(Object.entries(entry).filter(([key]) => KNOWN.includes(key))) : null;
    const valid = repository && validSourceGraph(repository.sourceGraph) && typeof repository.id === 'string' && !usable.some(item => item.id === repository.id) &&
      typeof repository.checkoutPath === 'string' && path.isAbsolute(repository.checkoutPath) &&
      (repository.workingCopy === undefined || (typeof repository.workingCopy === 'string' && path.isAbsolute(repository.workingCopy))) &&
      typeof repository.defaultBranch === 'string' && typeof repository.addedAt === 'string';
    if (valid) usable.push(repository);
  }
  return usable;
}

/** Entries whose manifest no longer loads are skipped, or listed with `problem` when `withBroken` is set so they can be removed. */
const present = file => access(file).then(() => true, () => false);
/** Native projects that exist in the folder now: android/ and ios/ are often not versioned, so a registration made from the Git tree can miss them. */
async function nativeOnDisk(checkout, packageRoot) {
  const base = path.join(checkout, packageRoot ?? '.');
  const android = await Promise.all(['build.gradle', 'build.gradle.kts', 'settings.gradle', 'gradlew'].map(name => present(path.join(base, 'android', name)))).then(found => found.some(Boolean));
  let workspace = null;
  for (const folder of ['ios/App', 'ios']) {
    const names = await readdir(path.join(base, folder)).catch(() => []);
    const found = names.find(name => name.endsWith('.xcworkspace')) ?? names.find(name => name.endsWith('.xcodeproj'));
    if (found) { workspace = path.posix.join(folder, found); break; }
  }
  return { android, workspace };
}

export async function listRepositories(root = dataDir, { withBroken = false } = {}) {
  const result = /** @type {any[]} */ ([]);
  for (const repository of await readCatalog(root)) {
    try {
      const manifest = await loadRepositoryManifest(repository.id, root);
      if (repository.sourceGraph) {
        requireCondition((!manifest.inspectedSha || repository.sourceGraph.repository.sha === manifest.inspectedSha) &&
          repository.sourceGraph.repository.projects.some(project =>
            project.root === (manifest.packageRoot ?? '.') && project.apps.some(app =>
              app.name === manifest.angularProject && app.root === (manifest.projectRoot ?? '.'))), 'MANIFEST_INVALID');
      }
      const disk = await nativeOnDisk(repository.checkoutPath, manifest.packageRoot);
      const platforms = { ...manifest.platforms, ...(disk.android && !manifest.platforms?.android ? { android: { projectDir: 'android' } } : {}),
        ...(disk.workspace && !manifest.platforms?.ios ? { ios: { workspace: disk.workspace } } : {}) };
      result.push({ ...repository, manifest: { ...manifest, platforms } });
    } catch (error) {
      if (error.code !== 'MANIFEST_INVALID') throw error;
      if (withBroken) result.push({ id: repository.id, checkoutPath: repository.checkoutPath, problem: 'REGISTRATION_INVALID' });
    }
  }
  return result;
}

/**
 * The one lookup by id. An entry whose manifest no longer loads fails with its own code instead of looking unregistered;
 * an id that is not in the catalog fails with ADAPTER_NOT_INSTALLED, or returns undefined with `optional`.
 */
export async function findRepository(root, id, { optional = false } = {}) {
  const entry = (await listRepositories(root, { withBroken: true })).find(item => item.id === id);
  if (entry?.problem) throw new RunnerError(entry.problem);
  requireCondition(entry || optional, 'ADAPTER_NOT_INSTALLED');
  return entry;
}

/**
 * The repository as one source mode reads it. Only `local` (Live Reload) reads a registered working copy;
 * ref and origin selections always resolve against the consumer checkout, which owns the real refs.
 */
export function forSourceMode(repository, sourceMode) {
  return sourceMode === 'local' && repository.workingCopy ? { ...repository, checkoutPath: repository.workingCopy } : repository;
}

/**
 * Live Reload without touching the read-only consumer checkout: registers an editable working copy
 * under dataDir. The catalog id stays the same, so manifest, profiles and secrets are unchanged.
 */
export async function registerWorkingCopy(id, root = dataDir, branch = undefined) {
  const entry = await findRepository(root, id);
  requireCondition(!entry.workingCopy, 'WORKING_COPY_ALREADY_REGISTERED');
  await mkdir(await ownedPath(root, 'working-copies'), { recursive: true, mode: 0o700 });
  const target = await ownedPath(root, `working-copies/${id}`);
  await createWorkingCopy({ source: entry.checkoutPath, target, branch: branch ?? entry.defaultBranch });
  return mutateCatalog(root, entries => {
    entries.find(item => item.id === id).workingCopy = target;
    return { id, workingCopy: target };
  });
}

/** The ids of the registered projects, read from the catalog alone. */
export async function listRegisteredIds(root = dataDir) {
  return (await readCatalog(root)).map(entry => entry.id);
}

/** The registered Live Reload copies, read from the catalog alone (no manifests, no checkout reads). */
export async function listWorkingCopies(root = dataDir) {
  return (await readCatalog(root)).filter(entry => entry.workingCopy);
}

/** Deletes the Live Reload copy and forgets it: the next run with Live Reload uses the project's own folder again. */
export async function removeWorkingCopy(id, root = dataDir) {
  return mutateCatalog(root, async entries => {
    const entry = entries.find(item => item.id === id);
    if (!entry?.workingCopy) return { id, removed: false };
    await removeTree(await ownedPath(root, `working-copies/${id}`));
    delete entry.workingCopy;
    return { id, removed: true };
  });
}

/**
 * A discovered Web app with no contract runs its own `npm start` (usually `ng serve`/`ionic serve`).
 * Plan and Start share this rule, so both bind the same profile into the plan digest.
 */
export function defaultWebProfile(repository, selection, packageText) {
  const manifest = repository?.manifest;
  if (selection.platform !== 'web' || !manifest || (manifest.kind === 'mfe' && manifest.adapterId === 'angular-mfe-web')) return undefined;
  try { return Object.hasOwn(JSON.parse(packageText ?? 'null')?.scripts ?? {}, 'start') ? { command: ['npm', 'run', 'start'] } : undefined; }
  catch { return undefined; }
}

/** What runs: the contract's entry for the selection; only a project without a contract falls back to what was detected. */
export function resolveRunProfile(repository, selection, contractProfile, packageText, { contract = false } = {}) {
  const pipeline = contractProfile ?? (selection.platform === 'web' && !contract ? defaultWebProfile(repository, selection, packageText) : {});
  // The project's single shared Xcode scheme, when the environment did not choose one.
  const detectedScheme = selection.platform === 'ios' ? repository?.manifest?.platforms?.ios?.scheme : undefined;
  return detectedScheme && pipeline && !pipeline.scheme ? { ...pipeline, scheme: detectedScheme } : pipeline;
}

async function mutateCatalog(root, fn) {
  await mkdir(root, { recursive: true, mode: 0o700 });
  return withFileLock(await ownedPath(root, 'catalog.lock'), async () => {
    const file = await ownedPath(root, 'catalog.json');
    const entries = await readCatalog(root);
    const result = await fn(entries);
    const temporary = await ownedPath(root, `catalog-${randomUUID()}.tmp`);
    try {
      const output = await open(temporary, 'wx', 0o600);
      try { await output.writeFile(JSON.stringify({ schemaVersion: 1, repositories: entries })); await output.sync(); } finally { await output.close(); }
      await rename(temporary, file);
    } finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
    return result;
  });
}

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

// O projeto declara flags de instalação no seu .npmrc; o Runner escreve o .npmrc da sessão e precisa repeti-las.
// Só flags não secretas aceitas pelo manifesto entram aqui: registry e token continuam vindo do armazenamento seguro.
async function inspectedNpmConfig(checkout, sha, app) {
  const tree = await gitTree(checkout, sha);
  const file = path.posix.join(app.packageRoot, '.npmrc');
  if (!tree.files.has(file)) return {};
  const text = await gitText(checkout, sha, tree, file);
  // npm aceita a chave sozinha como verdadeira (`legacy-peer-deps`) e também `=true/false`.
  const legacy = /^[ \t]*legacy-peer-deps[ \t]*(?:=[ \t]*(true|false)[ \t]*)?$/mi.exec(text);
  return legacy && (legacy[1] ?? 'true').toLowerCase() === 'true' ? { 'legacy-peer-deps': true } : {};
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
    const { discoverNodeVersion, NODE_DECLARERS } = await import('./project-contract.mjs');
    const found = await discoverNodeVersion(file => tree.files.has(file) ? gitText(checkout, inspected.repoSha, tree, file, { maxBytes: 256 * 1024 }) : null,
      { packageRoot: app.packageRoot, files: [...tree.files.keys()] });
    fixedNode = found?.version ?? chosenNode;
    requireCondition(typeof fixedNode === 'string' && /^\d+(\.\d+){0,2}$/.test(fixedNode), 'NODE_VERSION_UNDECLARED', { searched: NODE_DECLARERS });
  }
  const stages = projectContract
    ? Object.fromEntries(Object.keys(projectContract.environments).map(name => [name, { angularConfiguration: null }]))
    : suggestStages({ flavors: (app.native?.android?.flavors ?? []).map(flavor => flavor.name), angularConfigurations: 'angularConfigurations' in app ? app.angularConfigurations : [] });
  const manifest = { schemaVersion: 4, id, repositoryPackageName: app.packageName, kind: 'app',
    // The folder is how people name a project; the app name only disambiguates multi-app workspaces.
    displayName: (path.basename(checkout).length >= 3 ? `${path.basename(checkout)}${inspected.apps.length > 1 ? ` · ${app.name}` : ''}` : `${app.name} (${app.kind})`).slice(0, 90), adapterId: app.kind === 'ionic' ? 'ionic-app-web' : 'angular-app-web',
    inspectedSha: inspected.repoSha, projectRoot: app.projectRoot, packageRoot: app.packageRoot, defaultBranch, nodeVersionSource: fixedNode ? { kind: 'fixed', version: fixedNode } : { kind: nodeVersionFile === '.nvmrc' ? 'nvmrc' : nodeVersionFile === '.node-version' ? 'node-version' : 'engine' },
    npmConfig: await inspectedNpmConfig(checkout, inspected.repoSha, app), angularProject: app.name, serveTarget: 'serve', buildTarget: 'build',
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

export async function removeRepository(id, root = dataDir) {
  return mutateCatalog(root, async entries => {
    const index = entries.findIndex(entry => entry.id === id);
    if (index < 0) return { id, removed: false };
    let sessions = [];
    try { sessions = await readdir(path.join(root, 'sessions')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    for (const session of sessions) {
      let state;
      for (const name of ['state.json', 'session.json']) {
        try { state = JSON.parse(await readFile(await ownedPath(root, `sessions/${session}/${name}`, { existing: true }), 'utf8')); break; }
        catch (error) { if (error.code !== 'ENOENT') throw error; }
      }
      if (!state) throw new RunnerError('RUNNER_BUSY');
      const status = state.state ?? state.status;
      if (!['STOPPED', 'FAILED', 'NOT_RUN'].includes(status) && (!state.repositoryId || state.repositoryId === id)) throw new RunnerError('RUNNER_BUSY');
    }
    const [removed] = entries.splice(index, 1);
    if (removed.workingCopy) await removeTree(await ownedPath(root, `working-copies/${id}`));
    // Registering the same checkout again starts clean; the old manifest stays aside as evidence of past sessions.
    await mkdir(await ownedPath(root, 'projects/.removidos'), { recursive: true, mode: 0o700 });
    try {
      await rename(await ownedPath(root, `projects/${id}`, { existing: true }), await ownedPath(root, `projects/.removidos/${id}-${new Date().toISOString().replace(/[:.]/g, '-')}`));
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    return { id, removed: true };
  });
}
