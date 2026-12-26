// @ts-check
// Building the app of a version from its source, on this machine.
import { exec } from '../../../shared/process/execution/child/child.mjs';
import { readdir, readFile, writeFile } from '../../../shared/files/content/raw-fs.mjs';
import path from 'node:path';
import { RunnerError } from '../../../shared/domain/errors/errors.mjs';
import { signApp } from './code-signing.mjs';
import { redact, tool, toolEnv } from './update-tools.mjs';
import { NETWORK, AUTH, MINUTE } from './updates.constants.mjs';

/**
 * Points every "resolved" tarball of a lockfile at `registry`. npm's --replace-registry-host swaps only the
 * host, so a lockfile resolved through a path-prefixed mirror (e.g. /repository/<name>/) would 404 elsewhere.
 * Integrity hashes are kept: the tarballs are the same, only where they are downloaded from changes.
 */
export async function retargetLockfile(lockPath, registry) {
  const base = new URL(registry).href.replace(/\/$/, '');
  const lock = JSON.parse(await readFile(lockPath, 'utf8'));
  for (const [key, entry] of Object.entries(lock.packages ?? {})) {
    const name = key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length);
    const at = typeof entry.resolved === 'string' && key.includes('node_modules/') ? entry.resolved.indexOf(`/${name}/-/`) : -1;
    if (at >= 0) entry.resolved = base + entry.resolved.slice(at);
  }
  await writeFile(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
}

/** Real build: locked install + vite build + electron-builder --dir (no publish) + the local signing identity. */
export async function buildApp({ sourceDir, install, signal, onProgress, logFile, env = process.env, sign = signApp }) {
  if (process.platform === 'darwin') {
    try { await exec('/usr/bin/xcode-select', ['-p'], { shell: false, timeout: 10_000 }); }
    catch { throw new RunnerError('UPDATE_TOOLCHAIN_MISSING', { tool: 'xcode-clt' }); }
  }
  const npm = await tool('npm', install), node = await tool('node', install);
  // MR_NPM_REGISTRY: install from another registry (e.g. a mirror when the default one is unreachable).
  const registry = env.MR_NPM_REGISTRY ? ['--registry', env.MR_NPM_REGISTRY] : [];
  if (env.MR_NPM_REGISTRY) await retargetLockfile(path.join(sourceDir, 'package-lock.json'), env.MR_NPM_REGISTRY);
  const run = async (file, args, timeout, failure) => {
    try {
      const result = await exec(file, args, { cwd: sourceDir, encoding: 'utf8', shell: false, signal, timeout, maxBuffer: 64 * 1024 * 1024,
        env: { ...toolEnv(install), CSC_IDENTITY_AUTO_DISCOVERY: 'false' } });
      await writeFile(logFile, redact(`$ ${path.basename(file)} ${args.join(' ')}\n${result.stdout}${result.stderr}`), { flag: 'a' });
    } catch (error) {
      const output = `${error.stdout ?? ''}${error.stderr ?? ''}\n${error.message ?? ''}`;
      await writeFile(logFile, redact(`$ ${path.basename(file)} ${args.join(' ')}\n${output}`), { flag: 'a' });
      throw new RunnerError(failure === 'dependencies' && (NETWORK.test(output) || AUTH.test(output)) ? 'UPDATE_NETWORK_UNREACHABLE' : 'UPDATE_BUILD_FAILED',
        { step: failure, cause: failure === 'dependencies' ? 'registry' : 'build', log: logFile });
    }
  };
  onProgress?.({ step: 'dependencies' });
  await run(npm, ['ci', '--no-audit', '--no-fund', ...registry], 20 * MINUTE, 'dependencies');
  onProgress?.({ step: 'build' });
  await run(npm, ['run', 'build'], 10 * MINUTE, 'build');
  const builder = path.join(sourceDir, 'node_modules', 'electron-builder', 'cli.js');
  await run(node, [builder, '--dir', '--mac', process.arch === 'arm64' ? '--arm64' : '--x64', '--publish', 'never', '-c.mac.identity=-'], 15 * MINUTE, 'build');
  for (const folder of await readdir(path.join(sourceDir, 'release'))) {
    const apps = (await readdir(path.join(sourceDir, 'release', folder)).catch(() => [])).filter(name => name.endsWith('.app'));
    if (!apps.length) continue;
    const app = path.join(sourceDir, 'release', folder, apps[0]);
    if (process.platform === 'darwin') {
      const { identity, reason } = await sign(app);
      if (identity === 'adhoc') await writeFile(logFile, `Assinatura local indisponível, o app segue com a assinatura temporária: ${reason}\n`, { flag: 'a' });
    }
    return app;
  }
  throw new RunnerError('UPDATE_BUILD_FAILED', { step: 'build', cause: 'app-missing', log: logFile });
}
