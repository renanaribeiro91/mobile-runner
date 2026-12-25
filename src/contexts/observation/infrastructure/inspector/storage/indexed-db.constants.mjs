// @ts-check
export const indexedDbOpen = `function (name) { return new Promise(function (resolve, reject) { var request = indexedDB.open(name); request.onsuccess = function () { resolve(request.result); }; request.onerror = function () { reject(request.error); }; }); }`;
