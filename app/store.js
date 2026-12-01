// On-device storage (IndexedDB): the user's PDFs, the clause indexes built from
// them, and small settings (licence). Nothing here ever leaves the device.
const DB = 'balcheck', VER = 1;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      for (const s of ['files', 'indexes', 'kv']) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s);
    };
    r.onsuccess = () => {
      const d = r.result;
      // iPads drop the storage connection when the app sits in the background;
      // forget it so the next request opens a fresh one instead of failing
      d.onclose = () => { dbp = null; };
      d.onversionchange = () => { d.close(); dbp = null; };
      res(d);
    };
    r.onerror = () => { dbp = null; rej(r.error); };
    r.onblocked = () => { dbp = null; rej(new Error('storage is busy in another tab')); };
  });
  return dbp;
}
function run(store, mode, fn) {
  return open().then(d => new Promise((res, rej) => {
    const t = d.transaction(store, mode), s = t.objectStore(store);
    const req = fn(s);
    t.oncomplete = () => res(req && req.result);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error('storage aborted'));
  }));
}
// One retry on a fresh connection: a dropped connection throws as soon as a
// transaction is started on it.
function tx(store, mode, fn) {
  return run(store, mode, fn).catch((e) => {
    if (e && (e.name === 'InvalidStateError' || /connection|closing|closed/i.test(e.message || ''))) {
      dbp = null;
      return run(store, mode, fn);
    }
    throw e;
  });
}
export const get = (store, key) => tx(store, 'readonly', s => s.get(key));
export const put = (store, key, val) => tx(store, 'readwrite', s => s.put(val, key));
export const del = (store, key) => tx(store, 'readwrite', s => s.delete(key));
export const keys = (store) => tx(store, 'readonly', s => s.getAllKeys());

// Ask the browser not to clear our data when space is short (honoured for
// Home Screen apps on iPad, and by most desktop browsers).
export async function persist() {
  try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch (e) { /* ignore */ }
  return false;
}
