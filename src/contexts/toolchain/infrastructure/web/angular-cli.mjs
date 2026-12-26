import { access, realpath } from 'node:fs/promises';
import path from 'node:path';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';
import { inside } from '../../../../shared/files/paths/owned-paths.mjs';
import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';

/**
 * The Angular CLI the app resolves: its own node_modules, then each parent up to the session folder (hoisted workspaces keep it at the root).
 * The CLI must really live in the session or in the immutable dependency cache (node_modules may link there).
 */
export async function angularCliPath(work, boundary) {
  for (let dir = work; ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'node_modules/@angular/cli/bin/ng.js');
    if (await access(candidate).then(() => true, () => false)) {
      const canonical = await realpath(candidate);
      requireCondition(inside(await realpath(boundary), canonical) || inside(path.join(await realpath(dataDir).catch(() => dataDir), 'deps'), canonical), 'RUNNER_OWNERSHIP_REQUIRED');
      return candidate;
    }
    if (dir === boundary || dir === path.dirname(dir)) return path.join(work, 'node_modules/@angular/cli/bin/ng.js');
  }
}
