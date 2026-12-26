import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { ownedPath } from '../../../../../shared/files/paths/owned-paths.mjs';
import { withContractNode } from '../../../../projects/application/contract/reading/contract-fields.mjs';
import { readRevisionFile } from '../../../../projects/application/contract/reading/revision-files.mjs';
import { gitBlobFact } from '../../../../source/infrastructure/evidence/source-evidence.mjs';
import { cachedIndex } from '../../../../toolchain/infrastructure/node/download/node-index.mjs';
import { issue, pending } from '../report/plan-report.mjs';
import { VERSION_FILES } from './check-node.constants.mjs';
import { NEW_FILE } from '../../../../../shared/files/paths/owned-paths.constants.mjs';

const versionFileOf = kind => Object.hasOwn(VERSION_FILES, kind ?? '') ? VERSION_FILES[kind] : '.nvmrc';

/** The published list of Node versions, cached for a day; offline, an older cached copy still names the version to install. */
async function publishedVersions(runtimeDir, env, corporateCaFile) {
  try { return await cachedIndex(runtimeDir, env, corporateCaFile); }
  catch {
    const saved = await readFile(path.join(runtimeDir, 'index.json'), 'utf8').then(JSON.parse).catch(() => null);
    if (Array.isArray(saved)) return saved;
    throw new RunnerError('NODE_VERSION_UNRESOLVED');
  }
}

/** The files that say which Node the chosen commit asks for, copied to a folder of their own. */
async function stageNodeFiles(plan, folder, manifest) {
  await writeFile(path.join(folder, 'package.json'), plan.selectedPackageText, NEW_FILE);
  const versionFile = versionFileOf(manifest.nodeVersionSource?.kind);
  if (!versionFile) return;
  const versionPath = path.posix.join(plan.repository.manifest.packageRoot ?? '.', versionFile);
  const content = await readRevisionFile(plan.sourceRoot, plan.evidence.commitSha, versionPath, true);
  if (content === null) return;
  plan.evidence.sourceGraph?.facts.push(gitBlobFact(content, plan.evidence.commitSha, versionPath, 'node-runtime'));
  await writeFile(path.join(folder, versionFile), content, NEW_FILE);
}

/** The Runner installs the Node the project declares when the session starts, so an exact missing version is information, not a blocker. */
function missingNode(plan, error) {
  const version = error?.details?.version;
  if (error?.code !== 'NODE_RUNTIME_MISSING' || typeof version !== 'string') throw error;
  if (/^\d+(\.\d+)?$/.test(version)) {
    return issue('NODE_RUNTIME_MISSING', `O Node ${version} não está instalado e o Runner não alcançou a lista de versões para instalar a mais recente dele. Confira a conexão e verifique de novo.`);
  }
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw error;
  plan.evidence.nodeVersion = version;
  return { status: 'warn', message: `O Node ${version} será instalado ao iniciar a sessão.` };
}

export async function checkNode(plan) {
  if (!plan.repository || !plan.evidence.commitSha) return pending(plan.branchPending('a versão do Node'));
  const parent = await ownedPath(plan.root, 'preflight');
  await mkdir(parent, { recursive: true, mode: 0o700 });
  const folder = await mkdtemp(path.join(parent, 'node-'));
  try {
    const manifest = withContractNode(plan.repository.manifest, plan.projectContract);
    await stageNodeFiles(plan, folder, manifest);
    try { plan.nodeRuntime = await plan.runtimeResolver(folder, manifest, { env: plan.env, runtimeDir: path.join(plan.root, 'runtimes'), indexProvider: publishedVersions }); }
    catch (error) { return missingNode(plan, error); }
    plan.evidence.nodeVersion = plan.nodeRuntime.version;
    return { status: 'ok', message: `Node ${plan.nodeRuntime.version} pronto para este projeto.` };
  } finally { await rm(folder, { recursive: true, force: true }); }
}
