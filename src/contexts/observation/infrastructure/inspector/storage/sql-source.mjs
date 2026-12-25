// @ts-check
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';

const DB_FILE = /\.(db|sqlite3?|sqlitedb)$/i;
const SAFE_PATH = /^[A-Za-z0-9._ @=+-]+(\/[A-Za-z0-9._ @=+-]+)*$/;
// Browser caches and the system's own stores are not the app's data.
const NOISE = /^(Library\/(Caches|WebKit|HTTPStorages)\/|Library\/Application Support\/(Google|DT))/;
/** One word for the device's shell: names with spaces or quotes stay one argument. */
const quoted = (/** @type {string} */ value) => `'${value.replace(/'/g, `'\\''`)}'`;
const unreadable = (/** @type {string} */ reason) => new RunnerError('DATABASE_NOT_READABLE', { reason });
const checked = (/** @type {string} */ name) => { if (!SAFE_PATH.test(name) || name.includes('..')) throw new RunnerError('ARGUMENT_INVALID', { reason: 'Nome de banco inválido.' }); return name; };

/**
 * Where an Android app keeps its databases, read with `run-as`: the OS only allows it for debuggable builds.
 * @param {{ appId: string, adb: (args: string[]) => Promise<string>, adbBytes: (args: string[]) => Promise<Buffer> }} deps
 */
export function androidSource({ appId, adb, adbBytes }) {
  const explain = (/** @type {any} */ error) => {
    const text = String(error?.stderr ?? error?.message ?? error);
    if (/not debuggable/i.test(text)) return unreadable('O Android só deixa ler o banco de um app instalado como debug: este build é de produção.');
    if (/unknown package|not found/i.test(text)) return unreadable('O app não está instalado neste aparelho.');
    return unreadable('O Android recusou a leitura do banco do app.');
  };
  return {
    kind: 'sqlite',
    async list() {
      try { return (await adb(['shell', 'run-as', appId, 'ls', '-1', 'databases'])).split('\n').map(line => line.trim()).filter(name => DB_FILE.test(name)).map(name => ({ name })); }
      catch (error) { if (/No such file/i.test(String(/** @type {any} */ (error)?.stderr ?? /** @type {any} */ (error)?.message))) return []; throw explain(error); }
    },
    /** @param {string} name */
    async read(name) {
      checked(name);
      try { return { main: await adbBytes(['exec-out', 'run-as', appId, 'cat', quoted(`databases/${name}`)]), wal: await adbBytes(['exec-out', 'run-as', appId, 'cat', quoted(`databases/${name}-wal`)]).catch(() => undefined) }; }
      catch (error) { throw explain(error); }
    },
  };
}

/**
 * An iPhone app's data container, listed and copied with devicectl: the OS allows it for apps installed with the developer's signature.
 * @param {{ deviceId: string, appId: string, run: (args: string[]) => Promise<string>, readCopy: (args: string[]) => Promise<Buffer | undefined> }} deps
 * `run` returns the JSON devicectl wrote for the given arguments; `readCopy` copies one file out of the container and returns its bytes.
 */
export function iphoneSource({ deviceId, appId, run, readCopy }) {
  const base = ['--device', deviceId, '--domain-type', 'appDataContainer', '--domain-identifier', appId];
  const explain = () => unreadable('O iOS só deixa ler os dados de um app instalado com assinatura de desenvolvedor: este build não permite.');
  return {
    kind: 'sqlite',
    async list() {
      /** @type {{ name: string, size?: number }[]} */
      const found = [];
      for (const directory of ['Documents', 'Library']) {
        let files;
        try { files = JSON.parse(await run(['info', 'files', ...base, '--subdirectory', directory])).result?.files; } catch { throw explain(); }
        for (const file of files ?? []) {
          const name = `${directory}/${file.relativePath}`;
          if (!file.resources?.isDirectory && DB_FILE.test(name) && !NOISE.test(name)) found.push({ name, size: file.metadata?.size });
        }
      }
      return found;
    },
    /** @param {string} name */
    async read(name) {
      checked(name);
      const main = await readCopy(['copy', 'from', ...base, '--source', name]);
      if (!main) throw explain();
      return { main, wal: await readCopy(['copy', 'from', ...base, '--source', `${name}-wal`]).catch(() => undefined) };
    },
  };
}

/**
 * A Simulator app's container is a folder on this Mac.
 * @param {{ containerOf: () => Promise<string>, listFiles: (directory: string) => Promise<string[]>, readFile: (file: string) => Promise<Buffer> }} deps
 * `listFiles` returns the relative paths of every file below the directory (empty when it does not exist).
 */
export function simulatorSource({ containerOf, listFiles, readFile }) {
  return {
    kind: 'sqlite',
    async list() {
      const root = await containerOf();
      const found = [];
      for (const directory of ['Documents', 'Library'])
        for (const file of await listFiles(`${root}/${directory}`)) { const name = `${directory}/${file}`; if (DB_FILE.test(name) && !NOISE.test(name)) found.push({ name }); }
      return found;
    },
    /** @param {string} name */
    async read(name) {
      checked(name);
      const file = `${await containerOf()}/${name}`;
      return { main: await readFile(file), wal: await readFile(`${file}-wal`).catch(() => undefined) };
    },
  };
}
