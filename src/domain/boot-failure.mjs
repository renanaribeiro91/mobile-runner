// @ts-check
/**
 * What an app's console says about a native plugin the installed app does not have, once per plugin: a fact the message itself states.
 * `seen` remembers what was already said. A console error about the app starting is only a line of the page's log: whether the boot failed is decided
 * by the screen (`screenNotRendered`), never by the words of a message.
 * @param {{ severity?: string, message?: unknown }} log @param {Set<string>} seen @returns {{ code: string, message: string } | null}
 */
export function bootWarning(log, seen) {
  const text = String(log.message ?? '');
  const plugin = text.match(/"?([A-Za-z][\w-]*)"? plugin is not implemented on (ios|android)/i);
  if (!plugin || seen.has(`plugin:${plugin[1]}`)) return null;
  seen.add(`plugin:${plugin[1]}`);
  return { code: 'APP_NATIVE_PLUGIN_MISSING', message: `O app instalado não tem o plugin nativo ${plugin[1]} (${plugin[2]}). O build não o incluiu: rode a sessão de novo para recompilar com o \`cap sync\` do projeto e confira se o plugin está registrado nesta plataforma.` };
}

/** The first line of a console error and the project script it came from (file:line), skipping the Runner's own scripts. @param {{ message?: unknown }} log */
export function consoleCause(log) {
  const text = String(log.message ?? '');
  const line = text.split('\n').map(item => item.trim()).find(item => item && !/^@?https?:\/\/\S+:\d+:\d+$/.test(item)) ?? text.trim();
  const frame = [...text.matchAll(/https?:\/\/[^\s)]+\/([^/\s):]+):(\d+)/g)].find(found => !found[0].includes('/__runner/'));
  return `${line.slice(0, 160)}${frame ? ` (${frame[1]}:${frame[2]})` : ''}`;
}
