import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { inside } from '../../../../../shared/files/paths/owned-paths.mjs';
import { blockedName } from '../../git/working-copy/checked-files.mjs';
import { DEPENDENCY_GROUPS } from '../key/dependency-key.constants.mjs';
import { ARCHIVE } from './local-packages.constants.mjs';

/** `external` (Desenvolver only): `target(local)` is where a package outside the project (or an archive) lives on this computer; the ones found land in `external.found`. */
export function localReferences(workspace, manifestBytes, lockBytes, external) {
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
  for (const group of DEPENDENCY_GROUPS) {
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

export const missingPackage = ({ name, spec }) => new RunnerError('PATH_ESCAPE', { cause: `a dependência ${name ? `${name} ` : ''}aponta para ${spec}, que não existe neste computador. Confira o caminho ou gere o pacote de novo.` });
