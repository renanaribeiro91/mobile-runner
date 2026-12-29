// @ts-check
import { exec } from '../../../../shared/process/execution/child/child.mjs';
import { resolveBinary, spawnTarget } from '../../../../shared/process/execution/binary/resolve-binary.mjs';
import { windowsChildEnv } from '../../../../shared/process/execution/binary/windows-env.mjs';
import { toolSearchDirs } from '../../../toolchain/infrastructure/environment/tools/tool-search.mjs';
import { fix, fixes } from '../../domain/prerequisite-fixes.mjs';

/** Environment of a version probe: what the tool needs to start, nothing from the user's secrets. */
export function probeEnv(platform = process.platform, source = process.env) {
  const env = Object.fromEntries(['PATH', 'HOME', 'JAVA_HOME', 'DEVELOPER_DIR', 'ANDROID_HOME', 'ANDROID_SDK_ROOT', 'SystemRoot', 'WINDIR'].filter(key => source[key] !== undefined).map(key => [key, source[key]]));
  return { LANG: 'en_US.UTF-8', ...env, ...windowsChildEnv(platform, source) };
}

/** Whether a program is here and works. One that is here and only slow is installed; `TOOL_BROKEN` is one that is here and fails. */
export async function executable(id, label, name, args, options = {}) {
  const fixFor = options.fix ?? fixes[id] ?? fix;
  const missing = message => ({ id, status: 'missing', code: 'PREREQ_MISSING', message, fix: fixFor });
  let output, binary = '';
  try {
    binary = await resolveBinary(name, { extraDirs: toolSearchDirs(options.extraDirs) });
    const target = spawnTarget(binary, args);
    const result = await exec(target.file, target.args, { ...target.options, timeout: options.timeout ?? 4500, maxBuffer: 65536, env: probeEnv(), shell: false });
    output = result.stdout + result.stderr;
  } catch (error) {
    if (/** @type {any} */ (error)?.killed) return { id, status: 'ok', message: `${label} instalado.`, fix: fixFor };
    // macOS keeps shortcuts in /usr/bin for programs that are not there.
    return binary && !(process.platform === 'darwin' && binary.startsWith('/usr/bin/')) ? { ...missing(`${label} está instalado, mas não funciona.`), code: 'TOOL_BROKEN' } : missing(`${label} não encontrado.`);
  }
  if (options.accept) {
    // `accept` says yes with true, or says why not with a text.
    const verdict = await options.accept(output);
    if (verdict !== true) return { ...missing(typeof verdict === 'string' ? verdict : options.notAccepted ?? `${label} não encontrado.`), code: options.refused ?? 'PREREQ_MISSING' };
  }
  return { id, status: 'ok', message: `${label} disponível.`, fix: fixFor };
}
