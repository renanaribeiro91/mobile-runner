import path from 'node:path';

/** Where a Node folder keeps its program and its npm. */
export const nodeFiles = (folder, platform = process.platform) => platform === 'win32'
  ? { nodePath: path.join(folder, 'node.exe'), npmCliPath: path.join(folder, 'node_modules/npm/bin/npm-cli.js') }
  : { nodePath: path.join(folder, 'bin/node'), npmCliPath: path.join(folder, 'lib/node_modules/npm/bin/npm-cli.js') };

/** The name nodejs.org gives to the archive and to the folder inside it. */
export const releaseName = (version, platform, arch) => `node-v${version}-${platform === 'win32' ? 'win' : platform}-${arch}`;
