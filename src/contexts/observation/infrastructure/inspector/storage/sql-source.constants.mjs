// @ts-check
export const DB_FILE = /\.(db|sqlite3?|sqlitedb)$/i;
export const SAFE_PATH = /^[A-Za-z0-9._ @=+-]+(\/[A-Za-z0-9._ @=+-]+)*$/;
// Browser caches and the system's own stores are not the app's data.
export const NOISE = /^(Library\/(Caches|WebKit|HTTPStorages)\/|Library\/Application Support\/(Google|DT))/;
