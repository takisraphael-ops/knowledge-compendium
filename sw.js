const CACHE = "kc-app-v71";
const SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon.svg",
  "./icon-maskable.svg",
  "./css/tokens.css",
  "./css/base.css",
  "./css/overview.css",
  "./css/outline.css",
  "./css/panel.css",
  "./css/notes.css",
  "./css/reader.css",
  "./css/revise.css",
  "./css/abbr.css",
  "./css/glossary.css",
  "./css/diagrams.css",
  "./css/search.css",
  "./css/dark.css",
  "./css/print.css",
  "./css/revise-extras.css",
  "./css/pbq.css",
  "./css/readiness.css",
  "./css/sync-inbox.css",
  "./css/puzzle.css",
  "./css/exam.css",
  "./css/reader-enhance.css",
  "./css/knowledge-graph.css",
  "./assets/fonts/inter-latin.woff2",
  "./assets/fonts/newsreader-latin.woff2",
  "./assets/fonts/jetbrains-mono-latin.woff2",
  "./js/main.js",
  "./js/state.js",
  "./js/theme.js",
  "./js/unlock.js",
  "./js/chrome.js",
  "./js/topic-panel.js",
  "./js/router.js",
  "./js/outline-view.js",
  "./js/overview-view.js",
  "./js/nav.js",
  "./js/personal-notes.js",
  "./js/progress-io.js",
  "./js/search-ui.js",
  "./js/palette-search.js",
  "./js/study-metrics.js",
  "./js/glossary-view.js",
  "./js/diagram-lightbox.js",
  "./js/editor.js",
  "./js/edits-overlay.js",
  "./js/derived.js",
  "./js/ui-kit.js",
  "./js/model.js",
  "./js/search.js",
  "./js/notes.js",
  "./js/notes-markup.js",
  "./js/reader-content.js",
  "./js/reader-enhance.js",
  "./js/knowledge-graph.js",
  "./js/link-peek.js",
  "./js/reader-polish.js",
  "./js/crypto.js",
  "./js/route.js",
  "./js/cards.js",
  "./js/revise.js",
  "./js/revise-state.js",
  "./js/revise-ui.js",
  "./js/revise-session.js",
  "./js/revise-mock.js",
  "./js/revise-pbq.js",
  "./js/revise-readiness.js",
  "./js/revise-exam.js",
  "./js/schedule.js",
  "./js/progress.js",
  "./js/gist-sync.js",
  "./js/pbq.js",
  "./js/lenses.js",
  "./js/mcq.js",
  "./js/readiness.js",
  "./js/backlinks.js",
  "./js/glossary.js",
  "./js/abbr.js",
  "./js/abbr-lists.js",
  "./js/puzzle.js",
  "./js/exploded.js",
  "./js/rail.js",
  "./js/offline.js",
  "./js/sealed-storage.js",
  "./js/keystore.js",
  "./data/index.json",
  "./data/redirects.json",
];

// Encrypted data files saved for offline use on top of the shell. The subject
// list comes from data/index.json so new subjects are picked up without a code
// change. Each file is fetched and stored on its own, so one failure never
// breaks the install or the other files.
const EXTRA_DATA = ["pbqs.enc.json", "lenses.enc.json", "mcqs.enc.json"];
const DATA_FILE_RE = /^[A-Za-z0-9_-]+\.enc\.json$/;

function dataUrl(file) {
  return new URL("./data/" + file, self.location.href).href;
}

async function dataFiles() {
  const files = new Set(EXTRA_DATA);
  try {
    const res = await fetch(dataUrl("index.json"), { cache: "no-cache" });
    if (res.ok) {
      const index = await res.json();
      for (const b of (index && Array.isArray(index.branches)) ? index.branches : []) {
        if (b && typeof b.file === "string" && DATA_FILE_RE.test(b.file)) files.add(b.file);
      }
    }
  } catch { /* offline or bad index: keep the extras */ }
  return [...files];
}

async function precacheData({ onlyMissing = false } = {}) {
  const cache = await caches.open(CACHE);
  const files = await dataFiles();
  const failed = [];
  let saved = 0;
  await Promise.all(files.map(async (file) => {
    const url = dataUrl(file);
    try {
      if (onlyMissing && (await cache.match(url))) { saved += 1; return; }
      const res = await fetch(url, { cache: "no-cache" });
      if (!res.ok || res.type !== "basic") throw new Error(String(res.status));
      await cache.put(url, res);
      saved += 1;
    } catch {
      if (await cache.match(url).catch(() => null)) saved += 1;
      else failed.push(file);
    }
  }));
  return { total: files.length, saved, failed };
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => precacheData().catch(() => null))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("message", (event) => {
  const msg = event.data;
  if (!msg || msg.type !== "kc-precache") return;
  const port = event.ports && event.ports[0];
  const reply = (body) => { try { port && port.postMessage({ type: "kc-precache-result", ...body }); } catch { /* page gone */ } };
  event.waitUntil(
    precacheData({ onlyMissing: !!msg.onlyMissing })
      .then(reply, () => reply({ total: 0, saved: 0, failed: ["*"] }))
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  let url;
  try { url = new URL(req.url); } catch { return; }
  if (url.origin === "https://api.github.com") return;
  if (req.method !== "GET") return;
  if (url.origin !== self.location.origin) return;
  // One cache entry per file: query strings (cache-busters, ?from=...) are
  // dropped from the cache key so repeat visits never pile up copies.
  const key = url.origin + url.pathname;
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(key, copy)).catch(() => {});
        }
        return res;
      })
      .catch(async () => {
        const hit = await caches.match(key) || await caches.match(req, { ignoreSearch: true });
        if (hit) return hit;
        if (req.mode === "navigate") {
          const shell = await caches.match("./index.html");
          if (shell) return shell;
        }
        return Response.error();
      })
  );
});
