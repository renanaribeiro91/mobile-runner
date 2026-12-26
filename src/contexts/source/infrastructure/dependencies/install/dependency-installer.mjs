import { randomUUID } from 'node:crypto';
import { access, mkdir, open, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ownedPath } from '../../../../../shared/files/paths/owned-paths.mjs';
import { rename } from '../../../../../shared/files/content/raw-fs.mjs';
import { runInstaller } from './run-installer.mjs';

export const cachesOf = install => install.manager === 'pnpm' ? ['pnpm-store', 'pnpm-cache'] : install.manager === 'yarn' ? [install.berry ? 'yarn-berry' : 'yarn-cache'] : ['npm-cache'];

/** yarn and pnpm are npm packages: installed once under dataDir with the project's Node and run as `node <bin>`; no global, no corepack. */
export async function packageManagerBin(name, version, berry, { node, root, config, signal }) {
  const packageName = name === 'yarn' && berry ? '@yarnpkg/cli-dist' : name;
  const final = await ownedPath(root, `runtimes/package-managers/${name}@${version}`);
  const entry = async () => {
    const manifest = JSON.parse(await readFile(path.join(final, 'node_modules', packageName, 'package.json'), 'utf8'));
    return path.join(final, 'node_modules', packageName, typeof manifest.bin === 'string' ? manifest.bin : manifest.bin[name]);
  };
  if (await access(path.join(final, '.complete')).then(() => true, () => false)) return entry();
  const temp = await ownedPath(root, `runtimes/package-managers/${name}@${version}.tmp-${randomUUID()}`);
  await mkdir(temp, { recursive: true, mode: 0o700 });
  try {
    await writeFile(path.join(temp, 'package.json'), '{"private":true}', { flag: 'wx', mode: 0o600 });
    await config.withNpmrc(temp, () => runInstaller(node.nodePath, [node.npmCliPath, 'install', '--ignore-scripts', '--no-save', `${packageName}@${version}`],
      { cwd: temp, env: config.env(temp, node.nodePath), signal }));
    const marker = await open(path.join(temp, '.complete'), 'wx', 0o600); await marker.close();
    await rm(final, { recursive: true, force: true });
    // Another Runner process may have finished the same version first: its complete copy is as good as ours.
    await rename(temp, final).catch(async error => { if (!await access(path.join(final, '.complete')).then(() => true, () => false)) throw error; });
  } finally { await rm(temp, { recursive: true, force: true }); }
  return entry();
}
