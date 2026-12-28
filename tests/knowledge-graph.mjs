import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { deriveKey, decryptJson } from "../js/crypto.js";
import {
  BACKLINK_CAP,
  backlinkHref,
  buildBacklinkIndex,
  computePeekPosition,
  extractInternalLinks,
  getBacklinks,
  plainPreviewText,
  renderBacklinksSectionHtml,
  renderLinkPeekHtml,
  resolveLinkTargetId,
} from "../js/knowledge-graph.js";
import { check, root } from "./harness.mjs";

export async function runKnowledgeGraph() {
  // 1. extractInternalLinks ignores code fences, inline code, diagrams, and puzzles
  {
    const md = [
      "See [Ohm](#elec-ohm-watt) and [Logs](#/logic/mdeep-logs) and [Nested](#/cybersecurity/focus1/c48).",
      "Repeat [Ohm again](#elec-ohm-watt).",
      "Ignore `[CodeSpan](#fake-code)` and [Glossary](#/glossary/cpu) and [Revise](#/revise/mock).",
      "```md\n[Fenced](#fake-fence)\n```",
      "~~~\n[TildeFence](#fake-tilde)\n~~~",
      ":::diagram Test\n<svg><a href=\"#fake-diag\">[Diag](#fake-diag)</a></svg>\n:::",
      ":::puzzle\n{\"hint\":\"[Puz](#fake-puz)\"}\n:::",
    ].join("\n\n");
    const got = extractInternalLinks(md);
    check(
      "extractInternalLinks catches #id and #/slug/id while shielding code, diagram, puzzle, and reserved routes",
      got.join(",") === "elec-ohm-watt,mdeep-logs,c48"
    );
  }

  // 2. buildBacklinkIndex: dedupe, self-link exclusion, dead-link exclusion, cross-branch-first sorting
  {
    const nodes = [
      { id: "root", title: "Root", parentId: null, expanded: "" },
      { id: "tgt", title: "Target", parentId: "chem", expanded: "Self [me](#tgt) and [dead](#missing)." },
      { id: "s1", title: "Zeta Same", parentId: "chem", expanded: "[t](#tgt) and [t again](#/chemistry/tgt)." },
      { id: "s2", title: "Alpha Same", parentId: "chem", summary: "Refers to [t](#tgt).", expanded: "" },
      { id: "x1", title: "Beta Cross", parentId: "elec", expanded: "Uses [t](#tgt)." },
      { id: "x2", title: "Alpha Cross", parentId: "phy", expanded: "Also [t](#/chemistry/tgt)." },
    ];
    const resolve = (n) => {
      if (n.parentId === "elec") return { subjectId: "electrical", subjectTitle: "Electrical", subjectSlug: "electrical" };
      if (n.parentId === "phy") return { subjectId: "physics", subjectTitle: "Physics", subjectSlug: "physics" };
      return { subjectId: "chemistry", subjectTitle: "Chemistry", subjectSlug: "chemistry" };
    };
    const idx = buildBacklinkIndex(nodes, resolve);
    const refs = getBacklinks(idx, "tgt");
    check(
      "buildBacklinkIndex deduplicates, skips self/dead links, and sorts cross-branch entries first alphabetically",
      refs.map((r) => r.id).join(",") === "x2,x1,s2,s1" &&
      refs[0].isCrossBranch === true &&
      refs[1].isCrossBranch === true &&
      refs[2].isCrossBranch === false &&
      refs[3].isCrossBranch === false &&
      getBacklinks(idx, "missing").length === 0
    );
  }

  // 3. renderBacklinksSectionHtml: native hrefs, subject dots, cross-branch count, and hub cap
  {
    const entries = Array.from({ length: 13 }, (_, i) => ({
      id: `n${i}`,
      title: `Node ${i}`,
      subjectId: i < 2 ? "electrical" : "chemistry",
      subjectTitle: i < 2 ? "Electrical" : "Chemistry",
      subjectSlug: i < 2 ? "electrical" : "chemistry",
      isCrossBranch: i < 2,
    }));
    const html = renderBacklinksSectionHtml("tgt", entries, { rootId: "root", cap: BACKLINK_CAP });
    const hiddenCount = (html.match(/is-overflow"[^>]* hidden>/g) || []).length;
    check(
      "renderBacklinksSectionHtml caps hubs at 10 with Show all toggle and omits root/empty",
      BACKLINK_CAP === 10 &&
      renderBacklinksSectionHtml("root", entries, { rootId: "root" }) === "" &&
      renderBacklinksSectionHtml("tgt", [], { rootId: "root" }) === "" &&
      html.includes('id="kc-backlinks"') &&
      html.includes("2 cross-branch") &&
      html.includes('href="#/electrical/n0"') &&
      html.includes("--c:var(--subj-electrical)") &&
      html.includes('data-act="toggle-backlinks"') &&
      html.includes("Show all 13") &&
      hiddenCount === 3 &&
      backlinkHref({ id: "a", subjectSlug: "software" }) === "#/software/a"
    );
  }

  // 4. resolveLinkTargetId, plainPreviewText, renderLinkPeekHtml XSS safety, and computePeekPosition
  {
    check(
      "resolveLinkTargetId extracts internal topic IDs and rejects external/reserved/UI anchors",
      resolveLinkTargetId("#chem-doping", "https://app.test") === "chem-doping" &&
      resolveLinkTargetId("#/chemistry/chem-doping", "https://app.test") === "chem-doping" &&
      resolveLinkTargetId("https://app.test/index.html#/logic/mdeep-logs", "https://app.test") === "mdeep-logs" &&
      resolveLinkTargetId("https://example.com/#chem-doping", "https://app.test") === "" &&
      resolveLinkTargetId("mailto:a@b.com", "https://app.test") === "" &&
      resolveLinkTargetId("#/glossary/cpu", "https://app.test") === "" &&
      resolveLinkTargetId("#kc-backlinks", "https://app.test") === "" &&
      resolveLinkTargetId("#panel-explanation", "https://app.test") === ""
    );

    const peek = renderLinkPeekHtml({
      title: "Doping <script>alert(1)</script>",
      summary: "Uses **boron** and [bands](#chem-crystals) <img src=x onerror=y>.",
      subjectId: "chemistry",
      subjectTitle: "Chemistry & Materials",
      isCrossBranch: true,
      readMinutes: 4,
      diagramCount: 1,
      puzzleCount: 0,
      backlinkCount: 8,
    });
    check(
      "renderLinkPeekHtml escapes HTML, strips markdown summary, and displays cross-branch + stats",
      !peek.includes("<script>") &&
      !peek.includes("<img") &&
      peek.includes("&lt;script&gt;") &&
      peek.includes("Cross-branch") &&
      peek.includes("Uses boron and bands") &&
      peek.includes("~4 min · 1 diagram · 8 refs") &&
      peek.includes("Click to open") &&
      plainPreviewText("See [Ohm](#elec-ohm) and `V=IR`") === "See Ohm and V=IR"
    );

    const pBottom = computePeekPosition({ left: 100, top: 80, bottom: 100, width: 80 }, { width: 320, height: 150 }, { width: 1440, height: 900 });
    const pFlip = computePeekPosition({ left: 1380, top: 820, bottom: 840, width: 80 }, { width: 320, height: 150 }, { width: 1440, height: 900 });
    const pLeftClamp = computePeekPosition({ left: 4, top: 100, bottom: 120, width: 20 }, { width: 320, height: 150 }, { width: 1440, height: 900 });
    check(
      "computePeekPosition flips above near bottom and clamps strictly inside viewport margins",
      pBottom.placement === "bottom" && pBottom.top === 110 &&
      pFlip.placement === "top" && pFlip.left === 1440 - 320 - 12 && pFlip.top === 820 - 10 - 150 &&
      pLeftClamp.left === 12
    );
  }

  // 5. Architecture & SW/HTML wiring checks (including topic-panel.js <= 640 lines)
  {
    const lineCount = async (rel) => {
      const txt = await readFile(join(root, rel), "utf8");
      const n = txt.split("\n").length;
      return txt.endsWith("\n") ? n - 1 : n;
    };
    const [mainN, panelN, kgN, peekN, html, sw, oldPolishTest] = await Promise.all([
      lineCount("js/main.js"),
      lineCount("js/topic-panel.js"),
      lineCount("js/knowledge-graph.js"),
      lineCount("js/link-peek.js"),
      readFile(join(root, "index.html"), "utf8"),
      readFile(join(root, "sw.js"), "utf8"),
      readFile(join(root, "tests/reader-polish.mjs"), "utf8"),
    ]);
    check(
      `module caps and wiring: main=${mainN}<=350, topic-panel=${panelN}<=640, kg=${kgN}<=700, peek=${peekN}<=700, kc-app-v71`,
      mainN <= 350 &&
      panelN <= 640 &&
      kgN <= 700 &&
      peekN <= 700 &&
      html.includes('href="css/knowledge-graph.css"') &&
      sw.includes('const CACHE = "kc-app-v71"') &&
      sw.includes("./css/knowledge-graph.css") &&
      sw.includes("./js/knowledge-graph.js") &&
      sw.includes("./js/link-peek.js") &&
      Boolean(oldPolishTest)
    );
  }

  // 6. Live decrypted corpus backlink integrity (runs when KC_PASSPHRASE1 or KC_PASSPHRASE is set)
  const pass = process.env.KC_PASSPHRASE1 || process.env.KC_PASSPHRASE;
  if (pass) {
    const idxJson = JSON.parse(await readFile(join(root, "data/index.json"), "utf8"));
    const key = await deriveKey(pass, new Uint8Array(Buffer.from(idxJson.kdf.salt, "base64")), idxJson.kdf.iterations, true);
    const nodes = [];
    const branchOf = new Map();
    for (const b of idxJson.branches) {
      const enc = JSON.parse(await readFile(join(root, "data", b.file), "utf8"));
      const dec = await decryptJson(key, enc, b.id);
      for (const n of dec.nodes || []) {
        nodes.push(n);
        branchOf.set(n.id, b.id);
      }
    }
    const kg = buildBacklinkIndex(nodes, (n) => {
      const b = branchOf.get(n.id) || "";
      return { subjectId: b, subjectTitle: b, subjectSlug: b };
    });
    let selfLinks = 0;
    let crossEdges = 0;
    for (const [tgt, refs] of kg) {
      for (const ref of refs) {
        if (ref.id === tgt) selfLinks += 1;
        if (ref.isCrossBranch) crossEdges += 1;
      }
    }
    const doping = getBacklinks(kg, "chem-doping");
    const logs = getBacklinks(kg, "mdeep-logs");
    const logsSubjects = new Set(logs.map((r) => r.subjectId));
    check(
      `live corpus graph: 0 self-links, chem-doping cross-branch (${doping.length}), mdeep-logs hub (${logs.length} across ${logsSubjects.size} subjects), ${crossEdges} cross-branch edges`,
      selfLinks === 0 &&
      doping.some((r) => r.isCrossBranch && r.subjectId === "electrical") &&
      logs.length > 10 &&
      logsSubjects.size >= 3 &&
      crossEdges > 100
    );
  }
}
