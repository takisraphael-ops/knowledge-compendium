/**
 * "Remember the unlock on this device" storage.
 *
 * The AES key is kept as a non-extractable CryptoKey in IndexedDB. Browsers
 * can store CryptoKey objects there directly, and a non-extractable key can be
 * used to decrypt but never exported, so its raw bytes are not readable from
 * the profile on disk, from devtools, or by page script.
 *
 * Older versions wrote the raw key as base64 to localStorage (`kc-unlock-v1`).
 * `readSavedKey` moves such an entry into IndexedDB as a non-extractable key
 * and deletes the base64 copy.
 */
import { importRawKey } from "./crypto.js";

export const LEGACY_KEY_STORE = "kc-unlock-v1";
const DB_NAME = "kc-keystore";
const STORE = "keys";
const RECORD = "unlock";

function openDb(idb = globalThis.indexedDB) {
  return new Promise((resolve, reject) => {
    if (!idb) { reject(new Error("IndexedDB is not available")); return; }
    const req = idb.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
    req.onblocked = () => reject(new Error("IndexedDB is blocked"));
  });
}

async function withStore(mode, fn) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      let result;
      if (req) req.onsuccess = () => { result = req.result; };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error || new Error("IndexedDB transaction failed"));
      tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
    });
  } finally {
    db.close();
  }
}

/** Save a non-extractable key for this catalog's salt and iteration count. */
export async function saveKey({ key, salt, iterations }) {
  if (key?.extractable) throw new Error("Refusing to store an extractable key");
  await withStore("readwrite", (store) => store.put({ key, salt, iterations }, RECORD));
}

/** Remove the remembered key, including any legacy base64 copy. */
export async function forgetKey(storage = globalThis.localStorage) {
  try { storage?.removeItem(LEGACY_KEY_STORE); } catch { /* ignore */ }
  try { await withStore("readwrite", (store) => store.delete(RECORD)); } catch { /* nothing saved */ }
}

/**
 * The remembered key for this salt and iteration count, or null.
 * A legacy base64 key in localStorage is migrated on the way.
 */
export async function readSavedKey({ salt, iterations }, storage = globalThis.localStorage) {
  let legacy = null;
  try { legacy = JSON.parse(storage?.getItem(LEGACY_KEY_STORE) || "null"); } catch { legacy = null; }
  if (legacy && typeof legacy.key === "string") {
    try { storage.removeItem(LEGACY_KEY_STORE); } catch { /* ignore */ }
    if (legacy.salt === salt && legacy.iterations === iterations) {
      try {
        const key = await importRawKey(legacy.key, false);
        await saveKey({ key, salt, iterations }).catch(() => {});
        return key;
      } catch { /* malformed: fall through */ }
    }
  }
  let rec = null;
  try { rec = await withStore("readonly", (store) => store.get(RECORD)); } catch { return null; }
  if (!rec || rec.salt !== salt || rec.iterations !== iterations) return null;
  return rec.key instanceof CryptoKey ? rec.key : null;
}
