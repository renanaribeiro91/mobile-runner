import { spawn } from '../../../../shared/process/execution/child.mjs';
import { mkdir, lstat, readdir } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { freeBytesOf } from '../../../../shared/files/disk-free.mjs';
import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { resolveBinary } from '../../../../shared/process/execution/resolve-binary.mjs';
import { windowsChildEnv } from '../../../../shared/process/execution/windows-env.mjs';
import { git, gitEnv, shaValue } from './git-command.mjs';

/** The exit code of a child, or why it could not run. */
const closed = child => new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
/** The version exactly as committed: whatever the project versions, its own scripts may need. */
export async function stageGitSource({ root: gitRoot, sha, destination, quotaBytes = 20 * 1024 ** 3 }) {
  requireCondition(shaValue(sha), 'GIT_REF_INVALID');
  const tracked = await git(gitRoot, ['ls-tree', '-rlz', '--full-tree', sha], 30000);
  // Ref archives consist only of normal file entries and must fit the
  // logical quota and the physical disk BEFORE extracting any file.
  let bytes = 0;
  for (const record of tracked.split('\0')) {
    if (!record) continue;
    const info = /^(100644|100755) blob [a-f0-9]{40,64}\s+(\d+)\t/.exec(record);
    requireCondition(info, 'GIT_ARCHIVE_UNSAFE');
    bytes += Number(info[2]);
    requireCondition(Number.isSafeInteger(bytes) && bytes <= quotaBytes, 'DISK_BUDGET_INSUFFICIENT');
  }
  requireCondition(bytes + 2 * 1024 ** 3 <= await freeBytesOf(path.dirname(destination)), 'DISK_BUDGET_INSUFFICIENT');
  await mkdir(destination, { recursive: true, mode: 0o700 });
  const archive = spawn(await resolveBinary('git'), ['-C', gitRoot, 'archive', '--format=tar', sha], { shell: false, stdio: ['ignore', 'pipe', 'ignore'], env: gitEnv });
  const untar = spawn(await resolveBinary('tar'), ['-xf', '-', '-C', destination, ...(process.platform === 'win32' ? [] : ['--no-same-owner'])], { shell: false, stdio: ['pipe', 'ignore', 'ignore'], env: { ...windowsChildEnv(), PATH: process.env.PATH ?? '' } });
  // A tar that dies early closes the pipe: git has to stop with it instead of the write error taking the whole process down.
  void pipeline(archive.stdout, untar.stdin).catch(() => {});
  const [a, b] = await Promise.all([closed(archive), closed(untar)]);
  requireCondition(a === 0 && b === 0, 'GIT_ARCHIVE_FAILED');
  async function guard(directory) {
    for (const item of await readdir(directory, { withFileTypes: true })) {
      const p = path.join(directory, item.name);
      const st = await lstat(p);
      requireCondition(!st.isSymbolicLink() && (!st.isFile() || st.nlink === 1), 'GIT_ARCHIVE_UNSAFE');
      if (st.isDirectory()) await guard(p);
    }
  }
  await guard(destination);
  return { destination, sha, bytes };
}
