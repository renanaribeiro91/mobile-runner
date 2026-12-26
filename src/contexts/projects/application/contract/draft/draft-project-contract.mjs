import path from 'node:path';
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { draftEnvironments } from '../../../domain/contract/draft-environments.mjs';
import { projectFiles } from '../../../infrastructure/files/project-files.mjs';
import { discoverNodeVersion } from '../../execution/discover-node-version.mjs';
import { draftFederation } from './draft-federation.mjs';
import { inspectRepositoryPath } from '../../registration/inspect-projects.mjs';
import { formatProjectContract, parseProjectContract } from '../reading/project-contract.mjs';
import { reservedProblem } from '../reading/contract-checks.mjs';
import { PROJECT_CONTRACT_FILE } from '../reading/project-contract.constants.mjs';
import { MAX_VARIABLES } from './draft-project-contract.constants.mjs';
import { NODE_VERSION_FILES } from '../../../infrastructure/inspection/packages/package-facts.constants.mjs';

const { posix } = path;

async function packageScripts(files) {
  try { return JSON.parse(await files.packageText('package.json') ?? '{}').scripts ?? {}; }
  catch { return {}; /* invalid package.json: no script to suggest */ }
}

/** The variables the project lists in its .env.example, without the ones the Runner fills. */
async function draftVariables(files, requires, notes) {
  const example = await files.packageText('.env.example') ?? '';
  const names = [...new Set([...example.matchAll(/^[ \t]*(?:export[ \t]+)?([A-Z][A-Z0-9_]{1,80})[ \t]*=/gm)].map(match => match[1]))]
    .filter(name => !reservedProblem(name) && !requires.some(item => item.variable === name)).slice(0, MAX_VARIABLES);
  if (!names.length) return {};
  notes.push('Variáveis vieram do .env.example: marque "optional" e limite "environments" onde couber.');
  return { variables: names.map(name => ({ name })) };
}

/** Without a declaration in the project itself, the best hint is the Node its own tool files, CI or Dockerfile already use. */
async function draftNode(app, packageRoot, files, notes) {
  if (app.nodeEngine || (app.evidence ?? []).some(fact => NODE_VERSION_FILES.some(name => fact.relativePath === posix.join(packageRoot, name)))) return {};
  const found = await discoverNodeVersion(files.checkoutText, { packageRoot, files: await files.list('.github/workflows') });
  if (found) { notes.push(`"node" veio de ${found.source}: confira se é a versão que o app usa.`); return { node: found.version }; }
  const node = process.versions.node.split('.')[0];
  notes.push(`O projeto não declara Node e nenhuma imagem node foi achada no CI: "node" é o major usado pelo Runner (${node}). Revise.`);
  return { node };
}

/**
 * Suggests a .mobile-runner.json from what inspection found, for the person to review and save.
 * Never written by this function. Returns the contract and notes on what still needs a human decision.
 */
export async function draftProjectContract(checkoutPath, { inspect = inspectRepositoryPath, app: appName } = {}) {
  const report = await inspect(checkoutPath, 'HEAD');
  const app = (appName ? report.apps?.find(item => item.name === appName) : null) ?? report.apps?.[0];
  if (!app) throw new RunnerError('ADAPTER_NOT_INSTALLED');
  const packageRoot = app.packageRoot ?? '.', files = await projectFiles(checkoutPath, packageRoot), notes = [];
  if (!appName && report.apps.length > 1) notes.push(`O repositório tem ${report.apps.length} apps; o rascunho é de "${app.name}". Use o app certo e gere de novo se for outro.`);
  const environments = draftEnvironments(app, await packageScripts(files), notes);
  const federation = await draftFederation(app, files.packageText, notes);
  const contract = { schemaVersion: 3, environments, ...federation, ...await draftVariables(files, federation.requires ?? [], notes), ...await draftNode(app, packageRoot, files, notes) };
  parseProjectContract(JSON.stringify(contract));
  return { contract: JSON.parse(formatProjectContract(contract)), notes, file: posix.join(packageRoot, PROJECT_CONTRACT_FILE) };
}
