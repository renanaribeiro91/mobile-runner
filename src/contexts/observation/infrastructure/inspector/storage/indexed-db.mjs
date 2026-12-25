// @ts-check

const indexedDbOpen = `function (name) { return new Promise(function (resolve, reject) { var request = indexedDB.open(name); request.onsuccess = function () { resolve(request.result); }; request.onerror = function () { reject(request.error); }; }); }`;
/** The databases of the page and their object stores, with how many rows each has. */
export const indexedDbListing = `(async function () {
  if (!indexedDB.databases) return [];
  var open = ${indexedDbOpen}, out = [];
  for (var info of (await indexedDB.databases()).slice(0, 50)) {
    var db = await open(info.name), stores = [];
    for (var name of Array.prototype.slice.call(db.objectStoreNames)) {
      var count = await new Promise(function (resolve) { var request = db.transaction(name).objectStore(name).count(); request.onsuccess = function () { resolve(request.result); }; request.onerror = function () { resolve(undefined); }; });
      stores.push({ name: name, rows: count });
    }
    db.close(); out.push({ name: info.name, version: info.version, stores: stores });
  }
  return out;
})()`;
/** A page of rows of one object store, in cursor order. */
export const indexedDbRows = (/** @type {string} */ database, /** @type {string} */ store, /** @type {number} */ limit, /** @type {number} */ offset) => `(async function () {
  var db = await (${indexedDbOpen})(${JSON.stringify(database)});
  try {
    var rows = [], skipped = 0, more = false;
    await new Promise(function (resolve, reject) {
      var request = db.transaction(${JSON.stringify(store)}).objectStore(${JSON.stringify(store)}).openCursor();
      request.onerror = function () { reject(request.error); };
      request.onsuccess = function () {
        var cursor = request.result;
        if (!cursor) return resolve();
        if (skipped < ${offset}) { skipped++; return cursor.continue(); }
        if (rows.length >= ${limit}) { more = true; return resolve(); }
        var value; try { value = JSON.parse(JSON.stringify(cursor.value)); } catch (e) { value = String(cursor.value); }
        rows.push({ key: cursor.key, value: value }); cursor.continue();
      };
    });
    return { columns: ['key', 'value'], rows: rows, offset: ${offset}, more: more };
  } finally { db.close(); }
})()`;
