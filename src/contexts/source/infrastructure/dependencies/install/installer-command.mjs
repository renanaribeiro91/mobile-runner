import path from 'node:path';
import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { resolveBinary } from '../../../../../shared/process/execution/binary/resolve-binary.mjs';
import { installCommand } from '../../../../toolchain/domain/install-command.mjs';
import { PACKAGE_MANAGER_VERSIONS } from '../../../../toolchain/domain/install-command.constants.mjs';
import { packageManagerBin } from './dependency-installer.mjs';

/** The program and arguments that install the project's dependencies, always with the project's own Node. */
export async function installerCommand({ install, locked, node, root, config, signal }) {
  const manager = install.manager ?? 'npm';
  const [head, ...rest] = installCommand({ manager, berry: install.berry, locked, command: install.command });
  if (head === 'npm') return { file: node.nodePath, args: [node.npmCliPath, ...rest] };
  if (head === 'node') return { file: node.nodePath, args: rest };
  if (head === 'yarn' || head === 'pnpm') {
    const own = head === manager;
    const bin = await packageManagerBin(head, own ? install.version : PACKAGE_MANAGER_VERSIONS[head], own && install.berry, { node, root, config, signal });
    return { file: node.nodePath, args: [bin, ...rest] };
  }
  requireCondition(!/[\\/]/.test(head), 'COMMAND_INVALID');
  return { file: await resolveBinary(head, { env: { PATH: [path.dirname(node.nodePath), process.env.PATH ?? ''].join(path.delimiter) } }), args: rest };
}
