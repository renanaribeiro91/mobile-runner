// @ts-check
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';
import { exec } from '../../../../shared/process/execution/child/child.mjs';
import { resolveBinary } from '../../../../shared/process/execution/binary/resolve-binary.mjs';
import { nodeMirror } from '../../../toolchain/infrastructure/node/download/node-download.mjs';
import { toolSearchDirs } from '../../../toolchain/infrastructure/environment/tools/tool-search.mjs';
import { macFix } from '../../domain/prerequisite-fixes.mjs';

/** Node as the Runner uses it for projects: the ones it installed (runtimes/) and the one on this computer's PATH, never the Node bundled in the app. */
export function nodeItem({ runtimes, system, mirror = null, mirrorRejected = false }) {
  const found = [...runtimes.map(version => `${version} (instalado pelo Runner)`), ...(system ? [`${system} (do computador)`] : [])];
  const base = found.length
    ? `Node disponível para os projetos: ${found.join(', ')}. Cada projeto usa a versão que ele pede; se faltar, a verificação avisa e oferece instalar.`
    : 'Nenhum Node instalado ainda: o Runner instala a versão que cada projeto pedir.';
  if (mirrorRejected) return { id: 'node', status: 'warn', message: `${base} O espelho do Node configurado não é aceito (precisa ser https, sem usuário e senha).`, fix: macFix('node') };
  return { id: 'node', status: 'ok', message: mirror ? `${base} Espelho do Node em uso: ${mirror.host}${mirror.pathname}.` : base, fix: macFix('node') };
}

export async function detectNode() {
  const [runtimes, system] = await Promise.all([
    readdir(path.join(dataDir, 'runtimes')).then(names => names.filter(name => /^v\d+\.\d+\.\d+$/.test(name)).sort((a, b) => b.localeCompare(a, undefined, { numeric: true })), () => /** @type {string[]} */ ([])),
    resolveBinary('node', { extraDirs: toolSearchDirs() }).then(file => exec(file, ['--version'], { timeout: 20000 }).then(result => result.stdout.trim(), () => null), () => null),
  ]);
  try { return nodeItem({ runtimes, system, mirror: nodeMirror() }); }
  catch { return nodeItem({ runtimes, system, mirrorRejected: true }); }
}
