import path from 'node:path';
import { exec } from '../../../../../shared/process/execution/child/child.mjs';
import { resolveBinary } from '../../../../../shared/process/execution/binary/resolve-binary.mjs';
import { windowsChildEnv } from '../../../../../shared/process/execution/binary/windows-env.mjs';
import { PROJECT_CONTRACT_FILE } from './project-contract.constants.mjs';
import { readProjectFile } from '../../../infrastructure/contracts/project-file.mjs';

const revisionFiles = new Map();

export async function readRevisionFile(checkout, sha, name, optional = false) {
  const key = JSON.stringify([checkout, sha, name]);
  if (!revisionFiles.has(key)) {
    const git = await resolveBinary('git');
    const options = { timeout: 20000, maxBuffer: 4 * 1024 * 1024, env: { ...windowsChildEnv(), PATH: process.env.PATH ?? '', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1' } };
    const prefix = ['--literal-pathspecs', '-C', checkout];
    const listing = (await exec(git, [...prefix, 'ls-tree', '-z', sha, '--', name], options)).stdout;
    let value = null;
    if (listing) {
      const record = /^(100(?:644|755) blob [a-f0-9]{40,64})\t([^\0]+)\0$/.exec(listing);
      if (!record || record[2] !== name) throw Object.assign(new Error(), { code: 'CONTRACT_DRIFT' });
      value = (await exec(git, [...prefix, 'show', `${sha}:${name}`], options)).stdout;
    }
    if (value !== null && Buffer.byteLength(value) > 256 * 1024) return value;
    if (revisionFiles.size >= 64) revisionFiles.delete(revisionFiles.keys().next().value);
    revisionFiles.set(key, value);
  }
  const value = revisionFiles.get(key);
  if (value === null && !optional) throw Object.assign(new Error(), { code: 'CONTRACT_DRIFT' });
  return value;
}

/** The project's package.json as the version a selection means reads it: from disk for the working folder, from the commit otherwise (cached per commit, one read). */
export async function readPackageText(root, source, packageRoot = '.') {
  const name = path.posix.join(packageRoot, 'package.json');
  return source.mode === 'local' ? readProjectFile(root, name) : readRevisionFile(root, source.sha, name, true);
}

/**
 * The contract text of the version a selection means: the file as it is on disk for the working folder (so a
 * contract just saved runs before it is committed), the committed file for a branch.
 */
export async function readContractText(root, source, packageRoot = '.') {
  const name = path.posix.join(packageRoot, PROJECT_CONTRACT_FILE);
  return source.mode === 'local' ? readProjectFile(root, name) : readRevisionFile(root, source.sha, name, true);
}
