// @ts-check
/**
 * What an app's console says about a native plugin the installed app does not have, once per plugin: a fact the message itself states.
 * `seen` remembers what was already said. A console error about the app starting is only a line of the page's log: whether the boot failed is decided
 * by the screen (`screenNotRendered`), never by the words of a message.
 * @param {{ severity?: string, message?: unknown }} log @param {Set<string>} seen @param {string} [origin] where the page runs now, for the CORS case @returns {{ code: string, message: string } | null}
 */
export function bootWarning(log, seen, origin = '') {
  const text = String(log.message ?? '');
  if (/blocked by CORS policy|No 'Access-Control-Allow-Origin'|Access-Control-Allow-Origin/i.test(text)) {
    if (seen.has('cors')) return null;
    seen.add('cors');
    return { code: 'APP_REQUESTS_BLOCKED_BY_ORIGIN', message: `O servidor recusou chamadas do app por CORS${origin ? `: a página abriu em ${origin}` : ''}, e o servidor só libera a origem do próprio app. No Live Reload a origem é o endereço do Mac e muda a cada sessão, então o app pode não passar da splash. Para testar com a origem do app, use Instalar (app independente); nada foi trocado no app.` };
  }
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

/** The app called WebCrypto where the page has none: `crypto.subtle` only exists in a secure context. Only the words of a runtime error count, never a page that merely is insecure. @param {{ severity?: string, message?: unknown }} log */
export const webCryptoFailure = log => ['error', 'fatal'].includes(String(log.severity)) &&
  /crypto\.subtle|\bsubtle\.\w|SubtleCrypto|WebCrypto/i.test(String(log.message ?? ''));
