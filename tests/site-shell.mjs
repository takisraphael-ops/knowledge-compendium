import { allMainSrc, appCss, check, root } from "./harness.mjs";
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
    worker.includes('const CACHE = "kc-app-v27"') &&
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
    "service worker saves every data file listed in index.json plus the PBQs and lenses, one put per file, without failing the install",
    worker.includes("./js/offline.js") &&
    worker.includes('const EXTRA_DATA = ["pbqs.enc.json", "lenses.enc.json"]') &&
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
      "faded map nodes are dimmed by colour, not opacity, and the exam-version ring has a no-:has() fallback",
      cssSrc.includes(".node.dim { --fade: 45%; }") && cssSrc.includes(".node.path-dim { --fade: 30%; }") &&
      !cssSrc.includes(".node.dim { opacity: 0.45; }") &&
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
    "a printed topic drops the on-screen controls (back, revise, star, menu, jump bar, rail) and keeps title and breadcrumb",
    (appCss).includes(".panel-back, .panel-revise, .panel-tools, .panel-study-actions, .panel-star")
  );
  check(
    "reduced motion switches off all animations, transitions and smooth scrolling",
    (appCss).includes("animation-duration: 0.01ms !important;") &&
    (appCss).includes("html { scroll-behavior: auto !important; }")
  );
  const css = appCss;
  check(
    "side rail is hidden by default and only enabled at a 1280px-wide viewport when the pane has spare space",
    css.includes(".page-rail,\n.page-rail-wrap { display: none; }") &&
    css.includes("@media (min-width: 1280px)") &&
    css.includes("@container kc-panel (min-width: 940px)") &&
    css.includes("clamp(220px, calc(100cqi - 740px), 280px)") &&
    /@media \(min-width: 1280px\)[\s\S]*\.page-rail/.test(css)
  );
  check(
    "reading column fills the panel up to the rail, and the collapsed rail shrinks to a slim tab",
    css.includes(".panel-main { min-width: 0; --measure: 80rem; }") &&
    !/:root\.rail-collapsed \.panel-main \{/.test(css) &&
    /:root\.rail-collapsed \.page-rail-wrap \{\s*flex: 0 0 32px;/.test(css) &&
    css.includes(".page-rail[hidden] { display: none; }") &&
    /\.rail-toggle:focus-visible \{[^}]*outline: 2px solid/.test(css) &&
    // The collapsed rules live only inside the wide container query, so narrow layouts never change.
    css.indexOf(":root.rail-collapsed") > css.indexOf("@container kc-panel (min-width: 940px)") &&
    css.indexOf(":root.rail-collapsed") < css.indexOf(".rail-toggle {\n  display: none;")
  );
  const mainJs = allMainSrc;
  check(
    "wide default panel width leaves room for the rail and stays unchanged below 1280px",
    mainJs.includes("vw >= 1280") &&
    mainJs.includes("Math.max(Math.min(1040, vw * 0.75), vw * 0.68)") &&
    mainJs.includes("Math.max(640, vw * 0.54)")
  );
  check(
    "panel clicks wire the rail toggle and restore the saved collapsed choice on start",
    mainJs.includes('act === "rail-toggle"') &&
    mainJs.includes("setRailCollapsed(!isRailCollapsed())") &&
    mainJs.includes("initRailCollapsed();") &&
    mainJs.includes("collapsed: isRailCollapsed()")
  );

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
    "map-view.js", "topic-panel.js", "chrome.js", "unlock.js", "abbr-lists.js",
    "notes-markup.js", "revise-state.js", "revise-ui.js", "revise-session.js",
    "revise-mock.js", "revise-pbq.js", "revise-readiness.js",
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
