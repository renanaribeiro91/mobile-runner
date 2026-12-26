// @ts-check
import path from 'node:path';
import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { suggestStages } from '../../../../shared/domain/sessions/pipeline/stage.mjs';
import { nativePlatforms } from '../../domain/run/native-platforms.mjs';
import { declaredPlatforms } from '../../domain/run/project-run.mjs';
import { gitText, gitTree } from '../../infrastructure/inspection/git/git.mjs';
import { discoverNodeVersion } from './discover-node-version.mjs';
import { NODE_DECLARERS } from './discover-node-version.constants.mjs';
import { parseProjectContract } from '../contract/reading/project-contract.mjs';
import { PROJECT_CONTRACT_FILE } from '../contract/reading/project-contract.constants.mjs';
import { CI_FILE_BYTES, VERSION_FILE_KINDS } from './describe-project.constants.mjs';

const { posix } = path;

async function inspectedPort({ checkout, sha, tree }, app) {
  const json = async name => {
    const file = posix.join(app.packageRoot, name);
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

/** Where the Node version comes from. The contract's "node" counts as a declaration, like .nvmrc/.node-version or engines.node. */
async function nodeVersionSource({ checkout, sha, tree }, app, contract, chosen) {
  const file = Object.keys(VERSION_FILE_KINDS).find(name => app.evidence.some(fact => fact.relativePath === posix.join(app.packageRoot, name)));
  if (file) return { kind: VERSION_FILE_KINDS[file] };
  if (contract?.node || app.nodeEngine) return { kind: 'engine' };
  const read = async name => tree.files.has(name) ? gitText(checkout, sha, tree, name, { maxBytes: CI_FILE_BYTES }) : null;
  const found = await discoverNodeVersion(read, { packageRoot: app.packageRoot, files: [...tree.files.keys()] });
  const version = found?.version ?? chosen;
  requireCondition(typeof version === 'string' && /^\d+(\.\d+){0,2}$/.test(version), 'NODE_VERSION_UNDECLARED', { searched: NODE_DECLARERS });
  return { kind: 'fixed', version };
}

/** The folder is how people name a project; the app name only disambiguates multi-app workspaces. */
function displayNameOf(checkout, app, appCount) {
  const folder = path.basename(checkout);
  return (folder.length < 3 ? `${app.name} (${app.kind})` : appCount > 1 ? `${folder} · ${app.name}` : folder).slice(0, 90);
}

/** What the Runner keeps about a project it was given: how it runs, and where each fact came from. */
export async function describeProject({ id, checkout, inspected, app, defaultBranch, chosenNode }) {
  const sha = inspected.repoSha, revision = { checkout, sha, tree: await gitTree(checkout, sha) };
  const contractPath = posix.join(app.packageRoot, PROJECT_CONTRACT_FILE);
  const declared = revision.tree.files.has(contractPath) ? parseProjectContract(await gitText(checkout, sha, revision.tree, contractPath)) : null;
  const stages = declared
    ? Object.fromEntries(Object.keys(declared.environments).map(name => [name, { angularConfiguration: null }]))
    : suggestStages({ flavors: (app.native?.android?.flavors ?? []).map(flavor => flavor.name), angularConfigurations: app.angularConfigurations ?? [] });
  const evidence = app.evidence.map(fact => fact.relativePath);
  const manifest = { schemaVersion: 4, id, repositoryPackageName: app.packageName, kind: 'app', displayName: displayNameOf(checkout, app, inspected.apps.length),
    adapterId: app.kind === 'ionic' ? 'ionic-app-web' : 'angular-app-web', inspectedSha: sha, projectRoot: app.projectRoot, packageRoot: app.packageRoot, defaultBranch,
    nodeVersionSource: await nodeVersionSource(revision, app, declared, chosenNode), angularProject: app.name, serveTarget: 'serve', buildTarget: 'build',
    devServer: { port: await inspectedPort(revision, app), servePath: null },
    stages, variants: Object.keys(declared?.variants ?? {}), platforms: nativePlatforms(app, stages, declaredPlatforms(declared)),
    configurationContractRef: 'config.json', nativeMaterialization: null, evidence };
  const configuration = { schemaVersion: 4, repositoryId: id, status: 'AUDIT_CANDIDATE', sourceRef: { ref: 'HEAD', commit: sha },
    stageProfiles: Object.keys(stages), fieldDefinitions: [], auditEvidence: evidence };
  return { manifest, configuration };
}
