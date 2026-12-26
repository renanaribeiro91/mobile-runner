import { createHash } from 'node:crypto';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { availability, calledScripts } from '../../../domain/run/project-run.mjs';
import { dataDir } from '../../../../../shared/files/paths/paths.mjs';
import { readHead, readRef } from '../../../../source/infrastructure/git/working-copy/git-checkout-state.mjs';
import { readProjectFile, writeProjectFile } from '../../../infrastructure/contracts/project-file.mjs';
import { findRepository, forSourceMode } from '../../registration/catalog.mjs';
import { readContractText, readRevisionFile } from './revision-files.mjs';
import { formatProjectContract, parseProjectContract } from './project-contract.mjs';
import { PROJECT_CONTRACT_FILE } from './project-contract.constants.mjs';
import { contractProblemText } from '../../../domain/contract/contract-problems.mjs';
import { draftProjectContract } from '../draft/draft-project-contract.mjs';

const scriptNames = packageText => { try { return Object.keys(JSON.parse(packageText ?? '{}')?.scripts ?? {}); } catch { return []; } };

/** The version a selection means, and whether the project folder is on that branch (the only version a contract can be saved to). */
async function versionOf(registered, selection) {
  const mode = selection.sourceMode ?? 'local';
  const repository = forSourceMode(registered, mode);
  const folder = await readHead(registered.checkoutPath);
  const source = mode === 'ref' ? { mode, branch: selection.ref, ...await readRef(repository.checkoutPath, selection.ref) }
    : { mode, ...(repository.checkoutPath === registered.checkoutPath ? folder : await readHead(repository.checkoutPath)) };
  const editable = folder.branch !== 'DETACHED' && source.branch === folder.branch && (mode === 'ref' || repository.checkoutPath === registered.checkoutPath);
  return { repository, source, folder, editable, packageRoot: repository.manifest.packageRoot ?? '.' };
}

/**
 * What the project tab shows for a version: the contract (or why it is invalid), the scripts the version's
 * package.json offers, which combinations it configures, and whether it can be edited here.
 */
const views = new Map();
const platformCache = new Map();
/** Platforms the folder's contract configures: the menu's question, answered from the file's size and time so a repeat costs one stat. */
async function platformsOf(registered, root) {
  const file = path.join(registered.checkoutPath, registered.manifest.packageRoot ?? '.', PROJECT_CONTRACT_FILE);
  const info = await stat(file).catch(() => null);
  const signature = info ? `${info.mtimeMs}:${info.size}` : 'absent';
  const key = `${root}\0${registered.id}`;
  if (platformCache.get(key)?.signature === signature) return platformCache.get(key).platforms;
  let platforms = [];
  try {
    const contract = parseProjectContract(await readProjectFile(registered.checkoutPath, path.posix.join(registered.manifest.packageRoot ?? '.', PROJECT_CONTRACT_FILE)));
    const tables = contract?.variants ? Object.values(contract.variants).map(variant => variant.environments) : contract ? [contract.environments] : [];
    platforms = ['web', 'android', 'ios'].filter(platform => tables.some(table => Object.values(table ?? {}).some(entry => entry?.[platform])));
  } catch { /* an unreadable file configures nothing here; the project page says why */ }
  platformCache.set(key, { signature, platforms });
  return platforms;
}

export async function readProjectContract(selection, { root = dataDir } = {}) {
  const registered = await findRepository(root, selection?.repositoryId);
  if (selection.platformsOnly) return { platforms: await platformsOf(registered, root) };
  const { repository, source, folder, editable, packageRoot } = await versionOf(registered, selection);
  const sourceRoot = source.root ?? repository.checkoutPath;
  const file = path.posix.join(packageRoot, PROJECT_CONTRACT_FILE);
  const [text, packageText] = await Promise.all([readContractText(sourceRoot, source, packageRoot), readRevisionFile(sourceRoot, source.sha, path.posix.join(packageRoot, 'package.json'), true)]);
  // Everything below depends only on these inputs, so a repeat read of the same version costs the cheap reads above.
  const key = JSON.stringify([root, registered.id, source.mode, selection.ref ?? null, source.sha, folder.branch, createHash('sha256').update(text ?? '\0').digest('hex'), createHash('sha256').update(packageText ?? '\0').digest('hex')]);
  if (views.has(key)) return views.get(key);
  let contract = null, invalid;
  try { contract = parseProjectContract(text); }
  catch (error) { if (error.code !== 'PROJECT_CONTRACT_INVALID') throw error; invalid = { ...error.details, message: contractProblemText(error.details) }; }
  const draft = text === null && editable ? await draftProjectContract(registered.checkoutPath).catch(() => null) : null;
  const view = { repositoryId: registered.id, file, version: { mode: source.mode, ...(selection.ref ? { ref: selection.ref } : {}), branch: source.branch, sha: source.sha },
    folderBranch: folder.branch, editable, present: text !== null, ...(text !== null ? { text } : {}), contract, ...(invalid ? { invalid } : {}), scripts: scriptNames(packageText),
    ...(contract ? { availability: availability(contract) } : {}), ...(draft ? { draft } : {}) };
  if (views.size >= 32) views.delete(views.keys().next().value);
  views.set(key, view);
  return view;
}

/** Writes the contract to the project folder, validated by the same parser; only on the branch the folder is on. */
export async function saveProjectContract({ repositoryId, sourceMode, ref, contract }, { root = dataDir } = {}) {
  const registered = await findRepository(root, repositoryId);
  const { source, folder, editable, packageRoot } = await versionOf(registered, { sourceMode, ref });
  requireCondition(editable, 'PROJECT_CONTRACT_NOT_EDITABLE', { branch: source.branch, folderBranch: folder.branch });
  const text = formatProjectContract(contract);
  parseProjectContract(text);
  const file = path.posix.join(packageRoot, PROJECT_CONTRACT_FILE);
  await writeProjectFile(registered.checkoutPath, file, text);
  const packageText = await readRevisionFile(registered.checkoutPath, source.sha, path.posix.join(packageRoot, 'package.json'), true);
  const known = new Set(scriptNames(packageText));
  return { saved: true, file, branch: source.branch, missingScripts: calledScripts(contract).filter(name => !known.has(name)) };
}
