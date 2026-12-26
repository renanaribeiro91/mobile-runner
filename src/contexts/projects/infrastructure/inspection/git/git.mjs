// @ts-check
import { exec } from '../../../../../shared/process/execution/child/child.mjs';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { resolveBinary } from '../../../../../shared/process/execution/binary/resolve-binary.mjs';
import { windowsChildEnv } from '../../../../../shared/process/execution/binary/windows-env.mjs';
import { forbiddenSegment, BLOB_CACHE_LIMIT } from './git.constants.mjs';
import { COMMIT_SHA } from '../../../../../shared/domain/values/state/digests.constants.mjs';

function validPath(name) {
  return name && !name.includes('\\') && !name.startsWith('/') &&
    name.split('/').every(part => part && part !== '.' && part !== '..');
}

async function git(checkout, args, maxBuffer = 16 * 1024 * 1024) {
  try {
    const { stdout } = await exec(await resolveBinary('git'), ['--literal-pathspecs', '-C', checkout, ...args], {
      encoding: 'utf8', timeout: 20000, maxBuffer,
      env: { ...windowsChildEnv(), PATH: process.env.PATH ?? '', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1' },
    });
    return stdout;
  } catch { throw new RunnerError('GIT_REFERENCE_UNAVAILABLE'); }
}

/** Inventory only blobs from an exact commit. No checkout, hooks, or scripts run. */
export async function gitTree(checkout, sha) {
  requireCondition(path.isAbsolute(checkout) && COMMIT_SHA.test(sha), 'GIT_REF_INVALID');
  const output = await git(checkout, ['ls-tree', '-r', '-z', '--full-tree', sha]);
  const records = output.split('\0').filter(Boolean);
  requireCondition(records.length <= 100000, 'INSPECTION_LIMIT');
  const files = new Map(); const submodules = [];
  for (const record of records) {
    const match = /^(100644|100755|120000|160000) (blob|commit) ([a-f0-9]{40,64})\t([^\0]+)$/.exec(record);
    requireCondition(match && validPath(match[4]), 'INSPECTION_INVALID');
    if (match[4].split('/').some(part => forbiddenSegment.test(part))) continue;
    if (match[1] === '160000') submodules.push(match[4]);
    else if (match[1] !== '120000') files.set(match[4], { mode: match[1], blobSha: match[3] });
  }
  return { files, submodules };
}

const blobCache = new Map();

/** Reads only an inventoried regular blob and caps inspection input size. Blobs are content-addressed, so a read is reused. */
export async function gitText(checkout, sha, tree, relativePath, { maxBytes = 512 * 1024 } = {}) {
  requireCondition(path.isAbsolute(checkout) && COMMIT_SHA.test(sha) && validPath(relativePath) &&
    tree.files.has(relativePath), 'INSPECTION_INVALID');
  const { blobSha } = tree.files.get(relativePath);
  let content = blobCache.get(blobSha);
  if (content === undefined) {
    content = await git(checkout, ['show', `${sha}:${relativePath}`], maxBytes + 1024);
    if (Buffer.byteLength(content) <= maxBytes) {
      if (blobCache.size >= BLOB_CACHE_LIMIT) blobCache.delete(blobCache.keys().next().value);
      blobCache.set(blobSha, content);
    }
  }
  requireCondition(Buffer.byteLength(content) <= maxBytes && !content.includes('\0'), 'INSPECTION_LIMIT');
  return content;
}
