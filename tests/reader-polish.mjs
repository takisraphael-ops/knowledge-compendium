import { check, root } from "./harness.mjs";
import {
  SUBJECT_ACCENTS,
  TEXT_SIZE_KEY,
  applyTextSize,
  computeScrollProgress,
  detectCodeBadge,
  highlightCodeText,
  nextTextSize,
  readTextSize,
  subjectAccentVar,
  subjectPillHtml,
  textSizeLabel,
  writeTextSize,
} from "../js/reader-polish.js";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

function makeStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    _map: m,
  };
}

export async function runReaderPolish() {
  // 1. Badge detection across log, CLI, SQL, HTTP, and generic code
  {
    check(
      "detectCodeBadge classifies LOG, CLI, SQL, HTTP, and CODE accurately",
      detectCodeBadge("2026-12-24T08:00:00Z EventID=4625 FAILED logon 10.0.0.5", "") === "LOG" &&
      detectCodeBadge("grep -i failed /var/log/auth.log | sort | uniq -c", "") === "CLI" &&
      detectCodeBadge("SELECT * FROM users WHERE id = 1 OR 1=1;", "") === "SQL" &&
      detectCodeBadge("GET /admin HTTP/1.1\nHost: example.com", "") === "HTTP" &&
      detectCodeBadge("const x = 1 + 2;", "") === "CODE" &&
      detectCodeBadge("echo hi", "language-bash") === "CLI" &&
      detectCodeBadge("select 1", "language-sql") === "SQL" &&
      detectCodeBadge("echo hi", "language-powershell") === "CLI" &&
      detectCodeBadge('{"a": 1}', "language-json") === "JSON" &&
      detectCodeBadge("def f():\n  return 1", "language-python") === "PYTHON"
    );
    check(
      "detectCodeBadge classifies explicit text fences and plain ASCII traces/tables as TEXT while preserving CLI",
      detectCodeBadge("Segment | Fluid mOsm/kg\n--------+--------------\nLoop    | 1200", "language-text") === "TEXT" &&
      detectCodeBadge("Substrate: Palmitate (n = 16 carbons)\n1 NADH = 2.5 ATP | 1 FADH2 = 1.5 ATP", "language-txt") === "TEXT" &&
      detectCodeBadge("PARSE A --> VP-Attachment\n[S [NP I] [VP [V saw]]]", "language-plain") === "TEXT" &&
      detectCodeBadge("Step 1 -> find the root cause", "language-plaintext") === "TEXT" &&
      detectCodeBadge("Segment | Fluid mOsm/kg\n--------+--------------\nLoop    | 1200", "") === "TEXT" &&
      detectCodeBadge("PARSE A --> [NP I] [VP saw]", "") === "TEXT" &&
      detectCodeBadge("$ sudo tcpdump -i eth0 -nn port 53", "") === "CLI" &&
      detectCodeBadge("ps aux | grep sshd", "") === "CLI"
    );
  }

  // 2. Semantic highlighter XSS safety & token accuracy
  {
    const xss = '<script>alert("xss")</script> & <b>tag</b> 4625 10.0.0.1';
    const out = highlightCodeText(xss);
    check(
      "highlightCodeText escapes HTML and injects zero raw script tags",
      !out.includes("<script>") &&
      !out.includes("<b>") &&
      out.includes("&lt;script&gt;") &&
      out.includes("&lt;/script&gt;") &&
      out.includes("&amp;") &&
      out.includes('<span class="tok-alert">4625</span>') &&
      out.includes('<span class="tok-net">10.0.0.1</span>')
    );

    const winLog = "2026-12-24T08:12:34Z EventID=4625 FAILED from 192.168.1.40 dport=445; then 4688 SUCCESS ALLOW";
    const winHtml = highlightCodeText(winLog);
    check(
      "highlightCodeText highlights Windows Event IDs, timestamps, IPs, ports, alerts, and OK keywords",
      winHtml.includes('<span class="tok-time">2026-12-24T08:12:34Z</span>') &&
      winHtml.includes('<span class="tok-alert">4625</span>') &&
      winHtml.includes('<span class="tok-alert">FAILED</span>') &&
      winHtml.includes('<span class="tok-net">192.168.1.40</span>') &&
      winHtml.includes('<span class="tok-net">dport=445</span>') &&
      winHtml.includes('<span class="tok-net">4688</span>') &&
      winHtml.includes('<span class="tok-ok">SUCCESS</span>') &&
      winHtml.includes('<span class="tok-ok">ALLOW</span>')
    );

    const cli = "# hunt ssh failures\ngrep -i \"Failed\" /var/log/auth.log | awk '{print $1}' | tcpdump -nn";
    const cliHtml = highlightCodeText(cli);
    check(
      "highlightCodeText highlights comments, security binaries, and CLI flags while preserving raw text",
      cliHtml.includes('<span class="tok-comment"># hunt ssh failures</span>') &&
      cliHtml.includes('<span class="tok-cmd">grep</span>') &&
      cliHtml.includes('<span class="tok-flag">-i</span>') &&
      cliHtml.includes('<span class="tok-cmd">awk</span>') &&
      cliHtml.includes('<span class="tok-cmd">tcpdump</span>') &&
      cliHtml.includes('<span class="tok-flag">-nn</span>') &&
      cliHtml.replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&") === cli
    );
  }

  // 3. Reading text-size cycling & persistence
  {
    const store = makeStorage();
    const attrs = new Map();
    const fakeBtn = {
      dataset: {},
      textContent: "",
      title: "",
      setAttribute: (k, v) => attrs.set(k, v),
    };
    const fakeDoc = { documentElement: { dataset: {} } };

    check("readTextSize defaults to 'default'", readTextSize(store) === "default");
    const s1 = nextTextSize("default");
    writeTextSize(store, s1);
    applyTextSize(s1, fakeDoc, fakeBtn);
    const s2 = nextTextSize(s1);
    writeTextSize(store, s2);
    applyTextSize(s2, fakeDoc, fakeBtn);
    const s3 = nextTextSize(s2);
    writeTextSize(store, s3);

    check(
      "text-size cycles default -> large -> compact -> default and persists cleanly under kc.textSize.v1",
      TEXT_SIZE_KEY === "kc.textSize.v1" &&
      s1 === "large" &&
      s2 === "compact" &&
      s3 === "default" &&
      fakeDoc.documentElement.dataset.textSize === "compact" &&
      fakeBtn.textContent === "Aa−" &&
      textSizeLabel("large") === "Large" &&
      !store._map.has(TEXT_SIZE_KEY)
    );
    writeTextSize(store, "large");
    check(
      "readTextSize restores stored non-default preference",
      store._map.get(TEXT_SIZE_KEY) === "large" &&
      readTextSize(store) === "large"
    );
    writeTextSize(store, "bogus");
    check("writeTextSize normalizes unknown values to default", !store._map.has(TEXT_SIZE_KEY));
  }

  // 4. Per-subject accent mapping for all 12 subjects & root IDs
  {
    const pairs = [
      ["cybersecurity", "cyber", "var(--subj-cybersecurity)"],
      ["networking", "net", "var(--subj-networking)"],
      ["software", "s-software", "var(--subj-software)"],
      ["hardware", "s-computers", "var(--subj-hardware)"],
      ["electrical", "s-electrical", "var(--subj-electrical)"],
      ["physics", "s-physics", "var(--subj-physics)"],
      ["chemistry", "s-chemistry", "var(--subj-chemistry)"],
      ["ai", "s-ai", "var(--subj-ai)"],
      ["biology", "p2", "var(--subj-biology)"],
      ["logic", "s-logic", "var(--subj-logic)"],
      ["humanities", "s-humanities", "var(--subj-humanities)"],
      ["language", "s-language", "var(--subj-language)"],
    ];
    check(
      "subjectAccentVar maps all 12 subject slugs and root IDs with safe fallback",
      pairs.every(([slug, id, token]) => subjectAccentVar(slug) === token && subjectAccentVar(id) === token) &&
      subjectAccentVar("unknown") === "var(--teal)" &&
      subjectAccentVar("__proto__") === "var(--teal)" &&
      Object.keys(SUBJECT_ACCENTS).length === 24
    );
    const pill = subjectPillHtml("Cyber <Sec>", "var(--subj-cybersecurity)");
    check(
      "subjectPillHtml escapes subject title and attaches accent var",
      pill.includes("Cyber &lt;Sec&gt;") && pill.includes("--c:var(--subj-cybersecurity)")
    );
  }

  // 5. Scroll progress clamping
  {
    check(
      "computeScrollProgress clamps cleanly across empty, start, mid, and end states",
      computeScrollProgress(0, 500, 500) === 0 &&
      computeScrollProgress(-20, 1000, 500) === 0 &&
      computeScrollProgress(250, 1000, 500) === 0.5 &&
      computeScrollProgress(999, 1000, 500) === 1
    );
  }

  // 6. Shell wiring checks for Aa toggle, progress bar, and CSS polish hooks
  {
    const html = await readFile(join(root, "index.html"), "utf8");
    const tokensCss = await readFile(join(root, "css/tokens.css"), "utf8");
    const notesCss = await readFile(join(root, "css/notes.css"), "utf8");
    check(
      "index.html and CSS include Aa control, reading progress bar, subject tokens, and terminal styles",
      html.includes('id="text-size-btn"') &&
      html.includes('id="reading-progress"') &&
      tokensCss.includes("--subj-cybersecurity:") &&
      tokensCss.includes("--subj-software:") &&
      tokensCss.includes("--subj-electrical:") &&
      tokensCss.includes("--subj-physics:") &&
      tokensCss.includes("--subj-chemistry:") &&
      tokensCss.includes("--subj-ai:") &&
      tokensCss.includes("--subj-language:") &&
      tokensCss.includes("--specular-top:") &&
      notesCss.includes(".kc-term-head") &&
      notesCss.includes(".tok-alert") &&
      notesCss.includes(".table-wrap.is-scroll-right")
    );
  }

  // 7. Reader Polish v2 + Diagram Lightbox helpers & wiring
  {
    const {
      LIGHTBOX_ZOOMS,
      ZEN_MODE_KEY,
      computeTopicMeta,
      estimateReadMinutes,
      extractTocSlugs,
      readZenMode,
      renderTopicMetaHtml,
      siblingPrevNext,
      slugifyHeading,
      stepLightboxZoom,
      writeZenMode,
    } = await import("../js/reader-enhance.js");
    const { buildIndex } = await import("../js/model.js");

    const sampleMd = [
      "This is a clear explanation of algorithmic complexity.",
      ":::diagram\n<svg viewBox='0 0 100 100'><text>ignore many hidden svg words here one two three four five</text></svg>\n:::",
      ":::puzzle\n{\"mode\":\"sort\",\"items\":[\"a\",\"b\",\"c\"]}\n:::",
      "### Worked example",
      "Multiply the loop bounds together.",
      "### Practice",
      "1. What is O(n log n)?",
      "Answers",
      "1. Linearithmic time.",
    ].join("\n\n");
    const words440 = new Array(440).fill("token").join(" ");
    check(
      "estimateReadMinutes strips diagram/puzzle/SVG markup and estimates at 220 wpm",
      estimateReadMinutes("") === 0 &&
      estimateReadMinutes(":::diagram\n<svg><text>abc def</text></svg>\n:::") === 0 &&
      estimateReadMinutes(words440, 220) === 2 &&
      estimateReadMinutes(sampleMd, 220) === 1
    );

    const meta = computeTopicMeta({
      id: "swe-complexity",
      title: "Complexity",
      summary: "Big-O primer.",
      expanded: sampleMd,
    }, { childCount: 0 });
    const metaHtml = renderTopicMetaHtml(meta);
    check(
      "computeTopicMeta and renderTopicMetaHtml emit only non-zero pills",
      meta.readMinutes === 1 &&
      meta.diagramCount === 1 &&
      meta.puzzleCount === 1 &&
      meta.practiceCount === 1 &&
      meta.childCount === 0 &&
      meta.glossTerms === 0 &&
      metaHtml.includes("~1 min read") &&
      metaHtml.includes("1 diagram") &&
      metaHtml.includes("1 interactive lab") &&
      metaHtml.includes("1 practice Q") &&
      !metaHtml.includes("0 topic") &&
      !metaHtml.includes("0 term")
    );

    const glossMeta = computeTopicMeta({
      id: "g-swe",
      title: "Software Glossary",
      expanded: "### Amortized\nCost over time.\n\n### Idempotent\nSafe to retry.",
    });
    check(
      "computeTopicMeta counts glossary terms when node is a glossary",
      glossMeta.glossTerms === 2 && glossMeta.pills.some((p) => p.label === "2 terms")
    );

    const seen = new Set();
    const s1 = slugifyHeading("Worked example", seen);
    const s2 = slugifyHeading("Worked example", seen);
    const toc = extractTocSlugs([
      { text: "Overview", level: 2 },
      { text: "Worked example", level: 2 },
      { text: "Worked example", level: 3 },
      { id: "panel-diagram", label: "Diagram", level: 2 },
    ]);
    check(
      "slugifyHeading and extractTocSlugs produce unique, clean anchors",
      s1 === "worked-example" &&
      s2 === "worked-example-2" &&
      toc.length === 4 &&
      toc[1].id === "worked-example" &&
      toc[2].id === "worked-example-2" &&
      toc[3].id === "panel-diagram"
    );

    const idx = buildIndex([
      { id: "root", title: "Root", parentId: null },
      { id: "subj", title: "Subject", parentId: "root" },
      { id: "p1", title: "Pillar 1", parentId: "subj" },
      { id: "p2", title: "Pillar 2", parentId: "subj" },
      { id: "l1", title: "Leaf 1", parentId: "p1" },
      { id: "l2", title: "Leaf 2", parentId: "p1" },
      { id: "l3", title: "Leaf 3", parentId: "p1" },
      { id: "solo", title: "Solo", parentId: "p2" },
    ]);
    const mid = siblingPrevNext(idx, "l2");
    const first = siblingPrevNext(idx, "l1");
    const last = siblingPrevNext(idx, "l3");
    const filtered = siblingPrevNext(idx, "l1", new Set(["l1", "l3"]));
    check(
      "siblingPrevNext resolves same-parent siblings, respects filters, and omits root/subject/solo",
      siblingPrevNext(idx, "root").prev === null &&
      siblingPrevNext(idx, "root").next === null &&
      siblingPrevNext(idx, "subj").prev === null &&
      siblingPrevNext(idx, "subj").next === null &&
      siblingPrevNext(idx, "solo").prev === null &&
      siblingPrevNext(idx, "solo").next === null &&
      mid.prev?.id === "l1" && mid.next?.id === "l3" && mid.position === 2 && mid.total === 3 &&
      first.prev === null && first.next?.id === "l2" &&
      last.prev?.id === "l2" && last.next === null &&
      filtered.prev === null && filtered.next?.id === "l3" && filtered.total === 2
    );

    check(
      "stepLightboxZoom steps cleanly across [100, 150, 200, 250] and clamps bounds",
      LIGHTBOX_ZOOMS.join(",") === "100,150,200,250" &&
      stepLightboxZoom(100, -1) === 100 &&
      stepLightboxZoom(100, 1) === 150 &&
      stepLightboxZoom(150, 1) === 200 &&
      stepLightboxZoom(200, 1) === 250 &&
      stepLightboxZoom(250, 1) === 250 &&
      stepLightboxZoom(200, -1) === 150
    );

    const store = makeStorage();
    check("readZenMode defaults false", readZenMode(store) === false);
    writeZenMode(store, true);
    check(
      "writeZenMode persists under kc.zenMode.v1 and clears when disabled",
      ZEN_MODE_KEY === "kc.zenMode.v1" &&
      store._map.get(ZEN_MODE_KEY) === "1" &&
      readZenMode(store) === true &&
      writeZenMode(store, false) === false &&
      !store._map.has(ZEN_MODE_KEY)
    );

    const html = await readFile(join(root, "index.html"), "utf8");
    const sw = await readFile(join(root, "sw.js"), "utf8");
    check(
      "index.html and sw.js wire reader-enhance v2, native dialog lightbox, Zen exit pill, and versioned SW cache",
      html.includes('href="css/reader-enhance.css"') &&
      html.includes('<dialog id="diagram-lightbox" class="diagram-lightbox" closedby="any"') &&
      html.includes('id="diagram-zoom-in"') &&
      html.includes('id="diagram-zoom-out"') &&
      html.includes('id="diagram-zoom-reset"') &&
      html.includes('id="zen-exit-btn"') &&
      /const CACHE = "kc-app-v\d+"/.test(sw) &&
      sw.includes("./css/reader-enhance.css") &&
      sw.includes("./js/reader-enhance.js")
    );
  }
}
