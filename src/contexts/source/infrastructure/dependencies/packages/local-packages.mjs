import { createHash } from 'node:crypto';
import { chmod, lstat, mkdir, readdir, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { inside } from '../../../../../shared/files/paths/owned-paths.mjs';
import { blockedName, checkedEntry, checkedFile, unchanged } from '../../git/working-copy/checked-files.mjs';
import { MAX_LOCAL_BYTES } from '../../git/working-copy/checked-files.constants.mjs';
import { ARCHIVE, STAGED } from './local-packages.constants.mjs';

// A spec's path as it stands in the manifest or lockfile, with and without the `file:` prefix; exact string values only.
export function swapSpecs(bytes, pairs) {
  let text = bytes.toString('utf8');
  for (const [from, to] of pairs) for (const [a, b] of [[`file:${from}`, `file:${to}`], [from, to]]) text = text.split(JSON.stringify(a)).join(JSON.stringify(b));
  return Buffer.from(text);
}

/** `external` (Desenvolver only): `target(local)` is where a package outside the project (or an archive) lives on this computer; the ones found land in `external.found`. */
function localReferences(workspace, manifestBytes, lockBytes, external) {
  let manifest;
  try { manifest = JSON.parse(manifestBytes.toString('utf8')); }
  catch { throw new RunnerError('CONFIG_INVALID'); }
  const roots = new Set();
  // The working copy holds only the project: a local package outside it (or a hidden/secret file) is not there to install, as in CI.
  function resolveLocal(spec, name = '', declared = true) {
    const local = spec.slice(5);
    const resolved = path.resolve(workspace, local);
    if (external && local && !/[%?#\x00-\x1f]/.test(local) && !local.startsWith('//')) {
      const within = inside(workspace, resolved) && !ARCHIVE.test(local) && path.relative(workspace, resolved).split(path.sep).every(part => !blockedName(part));
      if (!within) {
        const target = external.target(local) ?? spec;
        if (declared) external.found.set(target, { target, spec, name, local });
        return { target };
      }
    }
    const kept = local && !/[\\%?#:\x00-\x1f]/.test(local) && !path.isAbsolute(local) && !path.win32.isAbsolute(local) && !local.startsWith('//') && !local.split('/').includes('..')
      && inside(workspace, resolved) && path.relative(workspace, resolved).split(path.sep).every(part => !blockedName(part));
    if (!kept) throw new RunnerError('PATH_ESCAPE', { cause: `a dependência ${name ? `${name} ` : ''}aponta para ${spec}, fora da pasta do projeto: o Runner (como a esteira) só instala o que está no repositório. Coloque o pacote dentro do projeto ou publique-o no registro.` });
    return path.relative(workspace, resolved);
  }
  function collect(value, name = '') {
    if (typeof value === 'string' && value.startsWith('file:')) { const found = resolveLocal(value, name); if (typeof found === 'string') roots.add(found); }
    else if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) collect(child, Array.isArray(value) ? name : key);
  }
  for (const group of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    collect(manifest[group]);
  }
  collect(manifest.overrides);
  const references = [...roots].sort();
  requireCondition(references.every((value, i) => !references.slice(0, i).some(parent => inside(parent, value))), 'PATH_ESCAPE');
  if (lockBytes) {
    let lock;
    try { lock = JSON.parse(lockBytes.toString('utf8')); }
    catch { throw new RunnerError('CONFIG_INVALID'); }
    function check(value, name = '') {
      if (typeof value === 'string' && value.startsWith('file:')) {
        const found = resolveLocal(value, name, false);
        if (!(typeof found === 'string' ? roots.has(found) : external.found.has(found.target))) throw new RunnerError('PATH_ESCAPE', { cause: `o package-lock.json aponta ${name ? `${name} ` : ''}para ${value}, que o package.json não declara. Rode npm install no projeto e faça commit do lockfile.` });
      } else if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) check(child, Array.isArray(value) || ['resolved', 'version', 'from'].includes(key) ? name : key.replace(/^.*node_modules\//, ''));
    }
    check(lock);
  }
  return references;
}

const missingPackage = ({ name, spec }) => new RunnerError('PATH_ESCAPE', { cause: `a dependência ${name ? `${name} ` : ''}aponta para ${spec}, que não existe neste computador. Confira o caminho ou gere o pacote de novo.` });

export async function localFingerprint(workspace, manifestBytes, destination, lockBytes, external) {
  const base = await realpath(workspace);
  requireCondition((await lstat(workspace)).isDirectory(), 'PATH_ESCAPE');
  if (external) { external.found = new Map(); external.staged = new Map(); }
  const refs = localReferences(base, manifestBytes, lockBytes, external);
  const hash = createHash('sha256');
  let total = 0;
  // `label` is the entry's path inside the staged tree; an outside package keeps its own source path apart from it.
  async function visit(source, label, root = false, outside = false) {
    const stat = await lstat(source, { bigint: true });
    requireCondition(!stat.isSymbolicLink() && (stat.isDirectory() || stat.isFile() && stat.nlink === 1n), 'PATH_ESCAPE');
    // Arquivos file: (tarballs) podem conter entradas não verificáveis antes da extração.
    requireCondition(!root || outside || stat.isDirectory(), 'PATH_ESCAPE');
    if (stat.isDirectory()) {
      const before = await checkedEntry(source, true);
      hash.update(JSON.stringify(['dir', label])).update('\n');
      if (destination) await mkdir(path.join(destination, label), { recursive: true, mode: 0o700 });
      const children = (await readdir(source)).sort();
      for (const name of children) {
        // A package of the person's own comes with its .git and node_modules: they are not part of what gets installed.
        if (outside && blockedName(name)) continue;
        requireCondition(!blockedName(name), 'PATH_ESCAPE');
        await visit(path.join(source, name), path.join(label, name), false, outside);
      }
      requireCondition(unchanged(before, await lstat(source, { bigint: true })) && await realpath(source) === source, 'PREFLIGHT_STALE');
    } else {
      const { bytes, mode } = await checkedFile(source);
      // Dependências file: transitivas exigem outro snapshot; impedir que npm leia fora dele.
      if (path.basename(label) === 'package.json') requireCondition(localReferences(path.dirname(source), bytes).length === 0, 'PATH_ESCAPE');
      total += bytes.length;
      requireCondition(total <= MAX_LOCAL_BYTES, 'PATH_ESCAPE');
      hash.update(JSON.stringify(['file', label, mode])).update('\n').update(String(bytes.length)).update(':').update(bytes);
      if (destination) {
        const target = path.join(destination, label);
        await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
        await writeFile(target, bytes, { flag: 'wx', mode: 0o600 });
        await chmod(target, mode);
      }
    }
  }
  for (const reference of refs) {
    hash.update(JSON.stringify(['ref', reference])).update('\n');
    const parts = reference.split(path.sep);
    for (let i = 1; i < parts.length; i++) await checkedEntry(path.join(base, ...parts.slice(0, i)), true);
    await visit(path.join(base, reference), reference, true);
  }
  const outside = [];
  for (const item of external?.found.values() ?? []) {
    const real = await realpath(item.target).catch(error => { if (['ENOENT', 'ENOTDIR'].includes(error.code)) throw missingPackage(item); throw error; });
    const stat = await lstat(real);
    const name = path.basename(real);
    const package_ = stat.isDirectory() ? await lstat(path.join(real, 'package.json')).then(file => file.isFile(), () => false) : stat.isFile() && ARCHIVE.test(name);
    if (!package_ || blockedName(name)) throw new RunnerError('PATH_ESCAPE', { cause: `a dependência ${item.name ? `${item.name} ` : ''}aponta para ${item.spec}, que não é um pacote (.tgz ou pasta com package.json) que o Runner possa instalar.` });
    // Where the copy lives is told by the file's own place, so the same package always lands in the same folder.
    const label = `${STAGED}/${external.staging ? `${createHash('sha256').update(real).digest('hex').slice(0, 12)}-${name}` : name}`;
    outside.push({ item, real, label });
  }
  for (const { item, real, label } of outside.sort((a, b) => a.label.localeCompare(b.label))) {
    hash.update(JSON.stringify(['outside', label])).update('\n');
    await visit(real, label, true, true);
    external.staged.set(item.local, label);
  }
  return hash.digest();
}

/** Every original path -> staged path pair across the install's folders; one path never stands for two different packages. */
export function stagedPairs(staged) {
  const pairs = new Map();
  for (const map of staged.values()) for (const [from, to] of map) {
    requireCondition(!pairs.has(from) || pairs.get(from) === to, 'PATH_ESCAPE', { cause: `o caminho ${from} aponta para pacotes diferentes em pastas diferentes do workspace.` });
    pairs.set(from, to);
  }
  return [...pairs];
}
