/**
 * A Storage-shaped wrapper that keeps private study data encrypted at rest.
 *
 * Personal notes and inbox captures are free text written by the owner, so
 * they get the same protection as the edit overlay: AES-GCM with the session
 * unlock key, one AAD per slot. Callers keep using the synchronous
 * getItem / setItem / removeItem calls of `localStorage` with the logical keys
 * (`kc-notes-v1`, `kc-inbox-v1`):
 *
 * - After `unlock(key)` the decrypted values live in memory only.
 * - Each write updates memory at once and queues an encrypted write to the
 *   backing store under a separate physical key (`kc-notes-sealed-v1`, ...).
 * - `lock()` drops the plaintext. Writes already queued finish with the key
 *   they captured, so a note flushed during Lock is not lost.
 * - While locked, sealed keys read as empty and writes throw.
 *
 * Every other key passes straight through to the backing store.
 *
 * Migration: a plaintext value left by an older version under the logical key
 * is merged into the sealed copy (newest edit wins) and then deleted.
 * A sealed value that does not decrypt with this key is moved aside to
 * `<sealedKey>:unreadable` and never overwritten.
 */
import { decryptUtf8, encryptUtf8 } from "./crypto.js";
import { INBOX_KEY, NOTES_KEY, mergeInbox, mergeNotes } from "./progress.js";

export const SEALED_SLOTS = Object.freeze([
  { key: NOTES_KEY, sealedKey: "kc-notes-sealed-v1", merge: mergeNotes, empty: (v) => !v || !Object.keys(v).length },
  { key: INBOX_KEY, sealedKey: "kc-inbox-sealed-v1", merge: mergeInbox, empty: (v) => !Array.isArray(v) || !v.length },
]);

function lockedError() {
  const err = new Error("Unlock the compendium before saving personal notes or inbox captures.");
  err.code = "locked";
  return err;
}

function isEnvelope(value) {
  return Boolean(
    value && typeof value === "object" && !Array.isArray(value) &&
    typeof value.iv === "string" && typeof value.ciphertext === "string"
  );
}

function parse(raw) {
  if (raw == null || raw === "") return null;
  try { return JSON.parse(raw); } catch { return null; }
}

/**
 * @param {Storage} backing usually `localStorage`
 * @param {{ onError?: (err: unknown) => void }} [opts]
 */
export function createSealedStorage(backing, { onError } = {}) {
  const slots = new Map(SEALED_SLOTS.map((slot) => [slot.key, slot]));
  /** logical key -> plaintext JSON string */
  const cache = new Map();
  let key = null;
  let chain = Promise.resolve();

  function enqueue(slot, value, cryptoKey) {
    chain = chain
      .then(async () => {
        if (value == null) {
          backing.removeItem(slot.sealedKey);
          return;
        }
        const envelope = await encryptUtf8(cryptoKey, value, slot.sealedKey);
        backing.setItem(slot.sealedKey, JSON.stringify(envelope));
      })
      .catch((err) => { onError?.(err); });
    return chain;
  }

  /**
   * Decrypt the sealed slots into memory and migrate legacy plaintext.
   * Resolves with `{ unreadable: string[] }`: logical keys whose sealed copy
   * did not decrypt and was moved aside.
   */
  async function unlock(cryptoKey) {
    await chain;
    key = cryptoKey;
    cache.clear();
    const unreadable = [];
    for (const slot of SEALED_SLOTS) {
      let value = null;
      const sealedRaw = backing.getItem(slot.sealedKey);
      if (sealedRaw) {
        const envelope = parse(sealedRaw);
        try {
          if (!isEnvelope(envelope)) throw new Error("not an envelope");
          value = parse(await decryptUtf8(cryptoKey, envelope, slot.sealedKey));
        } catch {
          const aside = `${slot.sealedKey}:unreadable`;
          if (backing.getItem(aside) == null) backing.setItem(aside, sealedRaw);
          backing.removeItem(slot.sealedKey);
          unreadable.push(slot.key);
          value = null;
        }
      }
      const legacy = parse(backing.getItem(slot.key));
      if (legacy != null) {
        value = slot.merge(value, legacy);
      }
      if (!slot.empty(value)) cache.set(slot.key, JSON.stringify(value));
      if (legacy != null) {
        // Write the merged copy encrypted first, then drop the plaintext.
        await enqueue(slot, cache.get(slot.key) ?? null, cryptoKey);
        backing.removeItem(slot.key);
      }
    }
    return { unreadable };
  }

  function lock() {
    key = null;
    cache.clear();
  }

  return {
    unlock,
    lock,
    /** Resolves once every queued encrypted write has reached the backing store. */
    flush: () => chain,
    get unlocked() { return key != null; },
    getItem(k) {
      if (slots.has(k)) return cache.has(k) ? cache.get(k) : null;
      return backing.getItem(k);
    },
    setItem(k, v) {
      const slot = slots.get(k);
      if (!slot) return backing.setItem(k, v);
      if (!key) throw lockedError();
      const text = String(v);
      cache.set(k, text);
      enqueue(slot, text, key);
    },
    removeItem(k) {
      const slot = slots.get(k);
      if (!slot) return backing.removeItem(k);
      if (!key) throw lockedError();
      cache.delete(k);
      enqueue(slot, null, key);
    },
  };
}
