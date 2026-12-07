/*
 * Offline copy. After an unlock the page asks the service worker to make
 * sure every encrypted data file (each subject, the PBQs and the exam
 * lenses) is saved in its cache, then reports the result in the utilities
 * menu. The files stay encrypted in the cache; nothing decrypted is stored.
 */
export const OFFLINE_NOTICE_KEY = "kc-offline-noticed-v1";

export function offlineStatusText(result, online = true) {
  if (!result) return online ? "Saving for offline…" : "Offline: using the saved copy";
  const { total = 0, saved = 0, failed = [] } = result;
  if (!online) return "Offline: using the saved copy";
  if (total > 0 && saved >= total && !failed.length) return "Saved for offline";
  if (saved > 0) return `Saved for offline: ${saved} of ${total} files`;
  return "Not saved for offline yet";
}

function askWorker(worker, msg, timeoutMs) {
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => reject(new Error("timeout")), timeoutMs);
    channel.port1.onmessage = (event) => {
      clearTimeout(timer);
      resolve(event.data || null);
    };
    worker.postMessage(msg, [channel.port2]);
  });
}

/**
 * Ask the service worker to save every data file. Resolves to
 * { total, saved, failed } or null when there is no service worker.
 */
export async function saveOfflineCopy({ onlyMissing = true, timeoutMs = 120000, nav = globalThis.navigator } = {}) {
  const sw = nav && nav.serviceWorker;
  if (!sw) return null;
  try {
    const reg = await Promise.race([
      sw.ready,
      new Promise((resolve) => setTimeout(() => resolve(null), 15000)),
    ]);
    const worker = reg && (reg.active || reg.waiting || reg.installing);
    if (!worker) return null;
    return await askWorker(worker, { type: "kc-precache", onlyMissing }, timeoutMs);
  } catch {
    return null;
  }
}

/**
 * Paint the status line and, the first time a full copy is saved on this
 * device, call notify() once (used for a short toast).
 */
export function wireOfflineStatus(el, { notify, storage = globalThis.localStorage, nav = globalThis.navigator } = {}) {
  if (!el || !nav || !nav.serviceWorker) {
    if (el) el.hidden = true;
    return Promise.resolve(null);
  }
  let last = null;
  const paint = () => {
    el.hidden = false;
    el.textContent = offlineStatusText(last, nav.onLine !== false);
    const full = last && last.total > 0 && last.saved >= last.total && !(last.failed || []).length;
    el.classList.toggle("is-ok", !!full);
    el.classList.toggle("is-warn", !!last && !full);
  };
  paint();
  if (!el.dataset.wired) {
    el.dataset.wired = "1";
    globalThis.addEventListener?.("online", () => { paint(); run(); });
    globalThis.addEventListener?.("offline", paint);
  }
  // Online: re-check every file so a subject updated since the last visit is
  // refreshed in the offline copy (revalidation is cheap when unchanged).
  // Offline: only report what is already saved.
  const run = () => saveOfflineCopy({ nav, onlyMissing: nav.onLine === false }).then((result) => {
    if (result) last = result;
    paint();
    const full = result && result.total > 0 && result.saved >= result.total && !(result.failed || []).length;
    if (full && notify) {
      let seen = false;
      try { seen = storage?.getItem(OFFLINE_NOTICE_KEY) === "1"; } catch { /* ignore */ }
      if (!seen) {
        try { storage?.setItem(OFFLINE_NOTICE_KEY, "1"); } catch { /* ignore */ }
        notify("Saved for offline: every subject now opens without a connection.");
      }
    }
    return result;
  });
  return run();
}
