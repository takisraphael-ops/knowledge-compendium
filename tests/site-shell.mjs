import { allMainSrc, appCss, check, root } from "./harness.mjs";
import { buildIndex, outlineOrder, prevNextInOrder } from "../js/model.js";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

export async function runSiteShell() {
  const page = await readFile(join(root, "index.html"), "utf8");
  const csp = page.match(/Content-Security-Policy" content="([^"]+)"/)?.[1] || "";
  check(
    "csp allows self-hosted fonts and the github api and keeps every other directive",
    csp === "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' https://api.github.com; object-src 'none'; base-uri 'none'; form-action 'self'"
  );
  const worker = await readFile(join(root, "sw.js"), "utf8");
  check(
    "service worker precaches gist sync, the puzzle and exploded-diagram modules, the page rail and self-hosted fonts and skips the github api",
    worker.includes('const CACHE = "kc-app-v71"') &&
    worker.includes("./js/puzzle.js") &&
    worker.includes("./js/exploded.js") &&
    worker.includes("./js/rail.js") &&
    worker.includes("./js/gist-sync.js") &&
    worker.includes("./assets/fonts/inter-latin.woff2") &&
    worker.includes("./assets/fonts/newsreader-latin.woff2") &&
    worker.includes("./assets/fonts/jetbrains-mono-latin.woff2") &&
    worker.includes('url.origin === "https://api.github.com"')
  );

  check(
    "service worker saves every data file listed in index.json plus the PBQs, lenses, and MCQs, one put per file, without failing the install",
    worker.includes("./js/offline.js") &&
    worker.includes('const EXTRA_DATA = ["pbqs.enc.json", "lenses.enc.json", "mcqs.enc.json"]') &&
    worker.includes("index.branches") &&
    worker.includes("await cache.put(url, res)") &&
    worker.includes(".then(() => precacheData().catch(() => null))") &&
    worker.includes('msg.type !== "kc-precache"') &&
    !/addAll\([^)]*DATA/.test(worker)
  );
  {
    const { offlineStatusText } = await import("../js/offline.js");
    check(
      "offline status line reads saved, partial, pending and offline states plainly",
      offlineStatusText({ total: 14, saved: 14, failed: [] }) === "Saved for offline" &&
      offlineStatusText({ total: 14, saved: 12, failed: ["a", "b"] }) === "Saved for offline: 12 of 14 files" &&
      offlineStatusText(null) === "Saving for offline…" &&
      offlineStatusText({ total: 14, saved: 14, failed: [] }, false) === "Offline: using the saved copy" &&
      offlineStatusText({ total: 14, saved: 0, failed: ["x"] }) === "Not saved for offline yet"
    );
  }
  check(
    "the utilities menu has a live offline status line and main.js wires it after unlock",
    page.includes('<p class="offline-status" id="offline-status" role="status" hidden></p>') &&
    allMainSrc.includes("wireOfflineStatus(els.offlineStatus, { notify: toast })")
  );
  check(
    "content tables fill the column and wrap words, and scroll containers are labelled regions",
    ((await readFile(join(root, "js/notes.js"), "utf8")) + "\n" + (await readFile(join(root, "js/notes-markup.js"), "utf8"))).includes('<div class="table-wrap" role="region" aria-label="Table"><table>') &&
    allMainSrc.includes("function markScrollableTables()")
  );
  check(
    "service worker keys its cache by path without the query string, and an online unlock refreshes every data file",
    worker.includes("const key = url.origin + url.pathname;") &&
    worker.includes("cache.put(key, copy)") &&
    (await readFile(join(root, "js/offline.js"), "utf8")).includes("onlyMissing: nav.onLine === false")
  );
  check(
    "accessibility: gate and map are main landmarks, search is a combobox, tables get unique labels",
    page.includes('<div id="gate" role="main">') && page.includes('<div id="stage" role="main">') &&
    page.includes('type="search" role="combobox"') &&
    allMainSrc.includes("function tableName(wrap, n)")
  );
  check(
    "the hidden exam-version radios show a focus ring on their label for keyboard users",
    (appCss).includes(".rev-ver:has(input:focus-visible) { outline: 2px solid var(--teal); outline-offset: 2px; }")
  );
  {
    const mainSrc = allMainSrc;
    check(
      "the glossary and search index are built after the first draw, and on first use if that comes sooner",
      mainSrc.includes("function ensureGlossaryBuilt()") && mainSrc.includes("function ensureSearchBuilt()") &&
      /ensureSearchBuilt\(\);\n  const raw = state\.query\.trim\(\);/.test(mainSrc) &&
      (mainSrc.match(/ensureGlossaryBuilt\(\)/g) || []).length >= 5 &&
      mainSrc.includes("cancelDeferredBuild();\n  deferred.glossary = false;")
    );
  }
  {
    const cssSrc = appCss;
    check(
      "the exam-version ring has a no-:has() fallback",
      cssSrc.includes("@supports not selector(:has(*))") && cssSrc.includes(".rev-ver input:focus-visible + span")
    );
  }
  {
    const man = JSON.parse(await readFile(join(root, "manifest.webmanifest"), "utf8"));
    check(
      "install metadata: a plain icon and a separate maskable icon, light and dark theme colours, fonts preloaded, and the icons are precached",
      man.icons.some((i) => i.src === "icon.svg" && i.purpose === "any") &&
      man.icons.some((i) => i.src === "icon-maskable.svg" && i.purpose === "maskable") &&
      !man.icons.some((i) => /maskable/.test(i.purpose) && /any/.test(i.purpose)) &&
      page.includes('media="(prefers-color-scheme: dark)"') && page.includes('rel="preload" href="assets/fonts/inter-latin.woff2"') &&
      worker.includes("./icon-maskable.svg")
    );
  }
  check(
    "a printed topic drops the on-screen controls (revise, star, menu, jump bar, rail, pager) and keeps title and breadcrumb",
    (appCss).includes(".panel-revise, .panel-tools, .panel-study-actions, .panel-star") &&
    (appCss).includes(".topic-pager")
  );
  check(
    "reduced motion switches off all animations, transitions and smooth scrolling",
    (appCss).includes("animation-duration: 0.01ms !important;") &&
    (appCss).includes("html { scroll-behavior: auto !important; }")
  );
  const css = appCss;
  check(
    "side rail is hidden by default and enabled via kc-panel container query with 72ch prose measure",
    css.includes(".page-rail,\n.page-rail-wrap { display: none; }") &&
    css.includes("@container kc-panel (min-width: 960px)") &&
    css.includes("--measure: 72ch;") &&
    css.includes(":root.rail-collapsed .page-rail-wrap") &&
    css.includes(".page-rail[hidden] { display: none; }") &&
    /\.rail-toggle:focus-visible \{[^}]*outline: 2px solid/.test(css) &&
    css.indexOf(":root.rail-collapsed") > css.indexOf("@container kc-panel (min-width: 960px)") &&
    css.indexOf(":root.rail-collapsed") < css.indexOf(".rail-toggle {\n  display: none;")
  );
  const mainJs = allMainSrc;
  check(
    "panel clicks wire the rail toggle and restore the saved collapsed choice on start",
    mainJs.includes('act === "rail-toggle"') &&
    mainJs.includes("setRailCollapsed(!isRailCollapsed())") &&
    mainJs.includes("initRailCollapsed();") &&
    mainJs.includes("collapsed: isRailCollapsed()")
  );

  // Two-pane outline shell checks
  const utilMenuStart = page.indexOf('id="util-menu"');
  const themeBtnPos = page.indexOf('id="theme-btn"');
  check(
    "two-pane outline shell: required controls exist, theme toggle sits outside Menu, and map markup is gone",
    page.includes('id="outline-view"') &&
    page.includes('id="panel"') &&
    page.includes('id="outline-toggle"') &&
    page.includes('id="outline-backdrop"') &&
    themeBtnPos > -1 && utilMenuStart > -1 && themeBtnPos < utilMenuStart &&
    !page.includes('id="viewport"') &&
    !page.includes('id="world"') &&
    !page.includes('id="edges"') &&
    !page.includes('id="nodes"') &&
    !page.includes('id="view-switch"') &&
    !page.includes('id="panel-resizer"') &&
    !page.includes("map-controls") &&
    !page.includes('id="hint"')
  );

  // No broken references to deleted mind-map files
  {
    const jsDir = join(root, "js");
    const jsFiles = (await readdir(jsDir)).filter((f) => f.endsWith(".js"));
    const refs = [];
    const checkText = (label, txt) => {
      for (const bad of ["map-view.js", "layout.js", "map.css"]) {
        if (txt.includes(bad)) refs.push(`${label}:${bad}`);
      }
    };
    checkText("index.html", page);
    checkText("sw.js", worker);
    for (const f of jsFiles) checkText(`js/${f}`, await readFile(join(jsDir, f), "utf8"));
    check(
      `no references to removed map files (map-view.js, layout.js, map.css)${refs.length ? ` (${refs.join(", ")})` : ""}`,
      refs.length === 0
    );
  }

  // Dark-first default check
  {
    const themeSrc = await readFile(join(root, "js/theme.js"), "utf8");
    check(
      "dark-first default in index.html and js/theme.js",
      page.includes('<html lang="en" data-theme="dark">') &&
      !themeSrc.includes("prefers-color-scheme: dark") &&
      themeSrc.includes('return "dark";')
    );
  }

  // Prev/Next outline order checks
  {
    const idx = buildIndex([
      { id: "s", title: "Subject", parentId: null },
      { id: "a", title: "A", parentId: "s" },
      { id: "a1", title: "A1", parentId: "a" },
      { id: "a2", title: "A2", parentId: "a" },
      { id: "b", title: "B", parentId: "s" },
    ]);
    const full = outlineOrder(idx, "s");
    const filtered = outlineOrder(idx, "s", new Set(["s", "a", "a2", "b"]));
    const first = prevNextInOrder(full, "s");
    const mid = prevNextInOrder(full, "a1");
    const last = prevNextInOrder(full, "b");
    check(
      "outlineOrder and prevNextInOrder follow DFS preorder and respect doc filters",
      full.join(",") === "s,a,a1,a2,b" &&
      filtered.join(",") === "s,a,a2,b" &&
      first.prevId === null && first.nextId === "a" &&
      mid.prevId === "a" && mid.nextId === "a2" &&
      last.prevId === "a2" && last.nextId === null &&
      mainJs.includes("topic-pager") &&
      mainJs.includes('data-act="open-pager"')
    );
  }
}
export async function runSiteShellFinal() {
  // --- service worker precaches every site module -----------------------------
  {
    const swSrc = await readFile(join(root, "sw.js"), "utf8");
    const listed = new Set([...swSrc.matchAll(/"\.\/js\/([^"]+\.js)"/g)].map((m) => m[1]));
    const onDisk = (await readdir(join(root, "js"))).filter((f) => f.endsWith(".js"));
    const missing = onDisk.filter((f) => !listed.has(f));
    const extra = [...listed].filter((f) => !onDisk.includes(f));
    check(`service worker SHELL lists exactly the js/ modules${missing.length || extra.length ? ` (missing: ${missing.join(", ") || "-"}; extra: ${extra.join(", ") || "-"})` : ""}`, !missing.length && !extra.length);
  }

  // --- remembered unlock is never stored as raw key bytes ---------------------
  {
    const mainSrc = allMainSrc;
    check("the unlock key is derived non-extractable and not exported", mainSrc.includes("state.iterations, false)") && !mainSrc.includes("exportRawKey"));
  }

}

export async function runArchitectureChecks() {
  const jsDir = join(root, "js");
  const cssDir = join(root, "css");
  const testsDir = join(root, "tests");
  const jsFiles = (await readdir(jsDir)).filter((f) => f.endsWith(".js")).sort();

  const staticImports = async (filePath) => {
    const text = await readFile(filePath, "utf8");
    const out = [];
    for (const m of text.matchAll(/^\s*(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?["'](\.\/[^"']+\.js)["']/gm)) {
      out.push(m[1].slice(2));
    }
    return [...new Set(out)];
  };

  // (a) No static-import cycles across js/*.js (empty allow-list)
  const graph = new Map();
  for (const f of jsFiles) graph.set(f, await staticImports(join(jsDir, f)));
  const visiting = new Set();
  const visited = new Set();
  const cycles = [];
  function dfs(node, stack) {
    if (visiting.has(node)) {
      cycles.push([...stack.slice(stack.indexOf(node)), node].join(" -> "));
      return;
    }
    if (visited.has(node)) return;
    visiting.add(node);
    stack.push(node);
    for (const next of graph.get(node) || []) {
      if (graph.has(next)) dfs(next, stack);
    }
    stack.pop();
    visiting.delete(node);
    visited.add(node);
  }
  for (const f of jsFiles) dfs(f, []);
  check(
    `no static-import cycles across js/*.js${cycles.length ? ` (${cycles.join("; ")})` : ""}`,
    cycles.length === 0
  );

  // (b) Every css/*.css file is linked in index.html and listed in sw.js SHELL, and vice versa
  const html = await readFile(join(root, "index.html"), "utf8");
  const swSrc = await readFile(join(root, "sw.js"), "utf8");
  const cssOnDisk = new Set((await readdir(cssDir)).filter((f) => f.endsWith(".css")));
  const cssLinked = new Set([...html.matchAll(/<link\s+rel="stylesheet"\s+href="css\/([^"]+\.css)"/g)].map((m) => m[1]));
  const cssCached = new Set([...swSrc.matchAll(/"\.\/css\/([^"]+\.css)"/g)].map((m) => m[1]));
  const eq = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));
  check(
    "every css/*.css file is linked in index.html and listed in sw.js SHELL, and vice versa",
    eq(cssOnDisk, cssLinked) && eq(cssOnDisk, cssCached)
  );

  // (c) No module imported by tests/*.mjs (directly or transitively) imports state.js
  const testFiles = (await readdir(testsDir)).filter((f) => f.endsWith(".mjs"));
  const roots = new Set();
  for (const tf of testFiles) {
    const text = await readFile(join(testsDir, tf), "utf8");
    for (const m of text.matchAll(/["']\.\.\/js\/([^"']+\.js)["']/g)) roots.add(m[1]);
  }
  const seen = new Set();
  const stack = [...roots];
  while (stack.length) {
    const cur = stack.pop();
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const next of graph.get(cur) || []) stack.push(next);
  }
  check(
    "no module imported by tests imports state.js, directly or transitively",
    !seen.has("state.js")
  );

  // (d) main.js <= 350 lines, and every js/*.js module added in Phase 1 <= 700 lines
  const ADDED_JS_MODULES = [
    "state.js", "theme.js", "ui-kit.js", "derived.js", "edits-overlay.js", "editor.js",
    "diagram-lightbox.js", "glossary-view.js", "search-ui.js", "progress-io.js",
    "personal-notes.js", "nav.js", "overview-view.js", "outline-view.js", "router.js",
    "topic-panel.js", "chrome.js", "unlock.js", "abbr-lists.js",
    "notes-markup.js", "revise-state.js", "revise-ui.js", "revise-session.js",
    "revise-mock.js", "revise-pbq.js", "revise-readiness.js",
    "study-metrics.js", "palette-search.js", "mcq.js", "revise-exam.js",
    "reader-content.js", "reader-enhance.js", "knowledge-graph.js", "link-peek.js", "reader-polish.js",
  ];
  const lineCount = async (file) => {
    const text = await readFile(join(jsDir, file), "utf8");
    const n = text.split("\n").length;
    return text.endsWith("\n") ? n - 1 : n;
  };
  const mainLines = await lineCount("main.js");
  const overCap = [];
  for (const f of ADDED_JS_MODULES) {
    const n = await lineCount(f);
    if (n > 700) overCap.push(`${f}=${n}`);
  }
  check(
    `main.js <= 350 lines (${mainLines}) and every added js/*.js module <= 700 lines${overCap.length ? ` (over: ${overCap.join(", ")})` : ""}`,
    mainLines <= 350 && overCap.length === 0
  );
}
