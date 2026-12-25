import { check } from "./harness.mjs";
import { buildBacklinkIndex, extractOutgoingIds } from "../js/backlinks.js";
import { emptyEdits, materialize, normalizeNode, searchBlob } from "../js/model.js";
import { frameDiagramFigure, renderKeyPoints, renderNotes } from "../js/notes.js";
import { explodedParts, hasExplodedParts } from "../js/exploded.js";

export async function runNotes() {
  const html = renderNotes(
    "Intro line\n@@ Oven log\n### Heat\n- steam the pot\n1. Wait\n2.✓ Bake\n| Stage | Time |\n| --- | --- |\n| Hot | 20 |\n@@ Tide book\nRising water."
  );
  check("source block", html.includes('class="src-block"') && html.includes("Oven log") && html.includes("Tide book"));
  check("heading bullet table", html.includes(`<h2 class="nh nh-3">`) && html.includes("<ul>") && html.includes("<ol>") && html.includes("<th>Stage</th>"));
  check("escapes html", !renderNotes("<script>").includes("<script>"));
  check("code url not autolinked", renderNotes("See `https://api.example.com/v1`").includes("<code>https://api.example.com/v1</code>"));

  const wideSvg = `<svg class="kc-diagram-wide" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400" role="img"><text x="508" y="36">Outside — unattainable</text></svg>`;
  const narrowSvg = `<svg class="kc-diagram-narrow" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 480" role="img"><text x="170" y="36">Outside — unattainable</text></svg>`;
  const diagramHtml = renderNotes(`:::diagram Production possibility frontier\n${wideSvg}\n${narrowSvg}\n:::`);
  const diagramAgain = renderNotes(`:::diagram Production possibility frontier\n${wideSvg}\n${narrowSvg}\n:::`);
  function countClass(html, cls) {
    return [...html.matchAll(new RegExp(`class="${cls}"`, "g"))].length;
  }
  const plateHtml = diagramHtml.slice(diagramHtml.indexOf('<div class="kc-diagram-plate">'), diagramHtml.indexOf('<div class="kc-diagram-toolbar">'));
  check(
    "one zoom control and one plate for a two-svg diagram",
    countClass(diagramHtml, "kc-diagram-zoom") === 1 &&
    countClass(diagramHtml, "kc-diagram-plate") === 1 &&
    countClass(diagramHtml, "kc-diagram-toolbar") === 1 &&
    diagramHtml.includes("kc-diagram-wide") &&
    diagramHtml.includes("kc-diagram-narrow") &&
    !plateHtml.includes("kc-diagram-zoom") &&
    diagramHtml.indexOf('class="kc-diagram-toolbar"') < diagramHtml.indexOf("<figcaption>") &&
    countClass(diagramAgain, "kc-diagram-zoom") === 1
  );
  const pbqHtml = frameDiagramFigure(`${wideSvg}${narrowSvg}`, "pbq-diagram");
  check(
    "one zoom control on a pbq figure with two svgs",
    pbqHtml.includes("pbq-diagram") &&
    countClass(pbqHtml, "kc-diagram-zoom") === 1 &&
    countClass(pbqHtml, "kc-diagram-plate") === 1 &&
    pbqHtml.includes("kc-diagram-wide") &&
    pbqHtml.includes("kc-diagram-narrow")
  );
  const explodedSvg = `<svg class="kc-diagram-wide" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200" role="img"><g data-part="box" data-dx="-120" data-dy="30"><title>Box &amp; lid</title><desc>Holds things.</desc><rect x="10" y="10" width="40" height="40"/><text class="kc-x-label" x="30" y="70">Box</text></g><g data-part="lid" data-dx="0" data-dy="0"><title>Lid</title><desc>Covers the box.</desc><rect x="60" y="10" width="40" height="10"/></g></svg>`;
  const explodedHtml = renderNotes(`:::diagram Parts of a box\n${explodedSvg}\n:::`);
  const parts = explodedParts(explodedSvg);
  check(
    "exploded diagram: figure gets kc-exploded, keeps one zoom control, and parts parse with offsets, titles and descriptions",
    explodedHtml.includes('<figure class="kc-diagram kc-exploded">') &&
    countClass(explodedHtml, "kc-diagram-zoom") === 1 &&
    explodedHtml.includes('data-part="box"') &&
    !diagramHtml.includes("kc-exploded") &&
    hasExplodedParts(explodedSvg) && !hasExplodedParts(wideSvg) &&
    parts.length === 2 &&
    parts[0].part === "box" && parts[0].dx === -120 && parts[0].dy === 30 &&
    parts[0].label === "Box & lid" && parts[0].caption === "Holds things." && parts[0].ownTransform === false &&
    parts[1].part === "lid" && parts[1].dx === 0
  );
}
export async function runNotesExtra() {
  const withPoints = normalizeNode({
    id: "kp", title: "Key points test", parentId: "root",
    keyPoints: ["AES uses 128-bit blocks.", "  ", "3DES is not for new encryption."],
    keyPointsFromOwner: true,
  });
  check("keyPoints kept", Array.isArray(withPoints.keyPoints) && withPoints.keyPoints.length === 2 && withPoints.keyPointsFromOwner === true);
  check("keyPoints dropped when empty", !("keyPoints" in normalizeNode({ id: "x", title: "X" })));
  check("searchBlob includes keyPoints", searchBlob(withPoints).includes("128-bit blocks"));
  const kpHtml = renderKeyPoints(withPoints);
  check("renderKeyPoints block", kpHtml.includes("panel-key-points") && kpHtml.includes("AES uses 128-bit blocks.") && kpHtml.includes("Drawn from the Key Points table"));
  check("renderKeyPoints empty", renderKeyPoints({ id: "z" }) === "");

  const withRelated = normalizeNode({ id: "rel", title: "Related", relatedIds: ["c2", "c2", "  ", 12, { id: "nope" }] });
  check("relatedIds kept", Array.isArray(withRelated.relatedIds) && withRelated.relatedIds.join() === "c2,12");
  check("relatedIds dropped when empty", !("relatedIds" in normalizeNode({ id: "x", title: "X", relatedIds: [] })));
  const relatedNodes = materialize(
    [{ id: "rel", title: "Related", parentId: null, relatedIds: ["c2"] }],
    emptyEdits()
  );
  check("materialize keeps relatedIds", relatedNodes[0].relatedIds.join() === "c2");

  const linkNodes = [
    { id: "root", title: "Root", parentId: null, summary: "", expanded: "" },
    { id: "c362", title: "Packet filter", parentId: "root", summary: "See #/networking/c48.", expanded: "Also `c1` and `c362`." },
    { id: "c48", title: "Firewall", parentId: "root", summary: "", expanded: "Pairs with `#/cybersecurity/c362` and `c362` again.", relatedIds: ["c362", "missing", "c362"] },
    { id: "c1", title: "Overview leaf", parentId: "root", summary: "Mention `nope` and c362 in prose.", expanded: "", text: "Ignore `#/networking/c48` and `c362`.", tidy: "`c48`" },
    { id: "networking", title: "Not the branch slot", parentId: "root", summary: "", expanded: "Route `#/networking/c48` must not treat the branch as a node." },
  ];
  const knownLinkIds = new Set(linkNodes.map((n) => n.id));
  check(
    "outgoing refs from related ids, hashes, and ticks",
    extractOutgoingIds(linkNodes[2], knownLinkIds).join() === "c362"
  );
  check(
    "hash and tick refs skip self, unknowns, and prose",
    extractOutgoingIds(linkNodes[1], knownLinkIds).join() === "c48,c1"
  );
  check("summary hash is a ref", extractOutgoingIds(linkNodes[4], knownLinkIds).join() === "c48");
  check("text and tidy are not scanned", extractOutgoingIds(linkNodes[3], knownLinkIds).join() === "");
  check(
    "nested hash keeps later segments only",
    extractOutgoingIds({ id: "other", expanded: "Open #/cybersecurity/c1/c362.", summary: "" }, knownLinkIds).join() === "c1,c362"
  );
  const linkIndex = buildBacklinkIndex(linkNodes, (node) => (
    node.id === "c48"
      ? { branchId: "cybersecurity", branchTitle: "Cybersecurity" }
      : { branchId: "networking", branchTitle: "Networking" }
  ));
  const packetRefs = linkIndex.get("c362");
  check(
    "reverse index lists each referrer once",
    packetRefs.length === 1 && packetRefs[0].id === "c48"
  );
  check(
    "reverse index keeps title and branch",
    packetRefs[0].title === "Firewall" && packetRefs[0].branchId === "cybersecurity" && packetRefs[0].branchTitle === "Cybersecurity"
  );
  check("unreferenced node is absent", !linkIndex.has("missing") && !linkIndex.has("root"));
  const firewallRefs = linkIndex.get("c48");
  check(
    "cross-subject referrers are indexed",
    firewallRefs.map((r) => r.id).join() === "c362,networking" && firewallRefs.every((r) => r.branchTitle === "Networking")
  );

  // Practice accordions + parsePracticePairs parity
  const { renderStudyLayers } = await import("../js/notes.js");
  const { parsePracticePairs } = await import("../js/cards.js");
  const sampleExpanded = [
    "Lead text.",
    "",
    "### Practice",
    "1. Which Windows Event ID logs a cleared Security log?",
    "2. Which Event ID logs a failed logon?",
    "3. Which Event ID logs a new process creation?",
    "",
    "**Answers**",
    "1. Event ID `1102` (Audit log was cleared).",
    "2. Event ID `4625` (An account failed to log on).",
    "3. Event ID `4688` (A new process has been created).",
  ].join("\n");
  const pracHtml = renderStudyLayers({ expanded: sampleExpanded });
  const pracPairs = parsePracticePairs(sampleExpanded);
  check(
    "practice renders 3 collapsed accordions with Reveal all button and preserves parsePracticePairs",
    (pracHtml.match(/<details class="practice-item">/g) || []).length === 3 &&
    !pracHtml.includes('<details class="practice-item" open') &&
    pracHtml.includes('data-act="practice-toggle-all"') &&
    pracHtml.includes("Reveal all") &&
    pracPairs.items.length === 3 &&
    pracPairs.items[0].a.includes("1102")
  );

  const fallbackExpanded = "### Practice\nRead the logs and note any anomalies.\n\n**Answers**\nLook for repeated 4625s followed by a 4624.";
  const fallbackHtml = renderStudyLayers({ expanded: fallbackExpanded });
  check(
    "freeform practice falls back to legacy Show answers disclosure",
    fallbackHtml.includes('<details class="practice-answers"><summary>Show answers</summary>')
  );

  const { inline, renderTermRuns, setTermLinker } = await import("../js/notes.js");
  const formattedLink = inline("[**NIST** `800-88`](https://example.com/a**b`c)");
  check(
    "inline() formats markdown inside link label without mangling href",
    formattedLink.includes('href="https://example.com/a**b`c"') &&
    formattedLink.includes("<strong>NIST</strong> <code>800-88</code>")
  );
  setTermLinker((term) => term === "MFA" ? "c10" : "");
  const termRunHtml = renderTermRuns({ items: [{ term: "MFA", def: "Multi-factor auth" }] });
  setTermLinker(null);
  check(
    "term-run links use portable relative #id hrefs",
    termRunHtml.includes('href="#c10"') && !termRunHtml.includes("github.io")
  );

  // Relative #id markdown links
  const multiRel = inline("Compare [Truth tables](#log14) with [De Morgan](#log217_a-b).");
  check(
    "inline() renders single and multiple relative #id links without target=_blank",
    multiRel.includes('<a href="#log14">Truth tables</a>') &&
    multiRel.includes('<a href="#log217_a-b">De Morgan</a>') &&
    !multiRel.includes("target=")
  );
  const tableRel = renderNotes("| Topic | Focus |\n| --- | --- |\n| [Wireshark](#ndeep-wireshark) | PCAP |");
  check(
    "table cells render relative #id markdown links cleanly",
    tableRel.includes('<td><a href="#ndeep-wireshark">Wireshark</a></td>') &&
    !tableRel.includes("](#")
  );
  const shieldedRel = inline("Literal `[Label](#id)` and `[Docs](https://example.com)` stay code.");
  check(
    "inline() shields backtick code spans from relative and external link conversion",
    shieldedRel.includes("<code>[Label](#id)</code>") &&
    shieldedRel.includes("<code>[Docs](https://example.com)</code>") &&
    !shieldedRel.includes("<a ")
  );
  const unsafeLinks = [
    inline("[x](javascript:alert(1))"),
    inline("[x](#bad id)"),
    inline('[x](#a"onclick=x)'),
    inline("[x](#_bad)"),
  ];
  check(
    "inline() rejects unsafe or malformed link targets",
    unsafeLinks.every((out) => !out.includes("<a"))
  );
  const escapedLabel = inline("[A < B](#log1) and [<img src=x>](#log1)");
  check(
    "inline() escapes HTML characters inside relative link labels",
    escapedLabel.includes('<a href="#log1">A &lt; B</a>') &&
    escapedLabel.includes('<a href="#log1">&lt;img src=x&gt;</a>') &&
    !escapedLabel.includes("<img")
  );
  const extAndSameSite = inline("[Docs](https://example.com) · [Bayes](https://takisraphael-ops.github.io/knowledge-compendium/#ldeep-bayes)");
  check(
    "inline() preserves target=_blank rel=noopener noreferrer on external and full https URLs",
    extAndSameSite.includes('<a href="https://example.com" target="_blank" rel="noopener noreferrer">Docs</a>') &&
    extAndSameSite.includes('<a href="https://takisraphael-ops.github.io/knowledge-compendium/#ldeep-bayes" target="_blank" rel="noopener noreferrer">Bayes</a>')
  );

  // Bold-italic & nested emphasis
  check(
    "inline() renders all four bold+italic combinations and bold-inside-italic",
    inline("***bold italic***") === "<strong><em>bold italic</em></strong>" &&
    inline("**bold *italic* bold**") === "<strong>bold <em>italic</em> bold</strong>" &&
    inline("**bold *italic***") === "<strong>bold <em>italic</em></strong>" &&
    inline("***italic* bold**") === "<strong><em>italic</em> bold</strong>" &&
    inline("*(Verdict: do **not** wait)*") === "<em>(Verdict: do <strong>not</strong> wait)</em>"
  );
  check(
    "inline() renders real corpus c5b, his3, his36, and c449 strings without star leaks while preserving c248-gloss mask",
    inline("- **ID Token says *who*; Access Token says *what you can touch*.**") ===
      "- <strong>ID Token says <em>who</em>; Access Token says <em>what you can touch</em>.</strong>" &&
    inline("the play ***Götz von Berlichingen*** (1773)") ===
      "the play <strong><em>Götz von Berlichingen</em></strong> (1773)" &&
    inline("His major printed work, ***Der grossen Wundartzney***") ===
      "His major printed work, <strong><em>Der grossen Wundartzney</em></strong>" &&
    inline('**Principal "*" + Effect Allow = open to the planet.**') ===
      "<strong>Principal &quot;*&quot; + Effect Allow = open to the planet.</strong>" &&
    inline("***-**-1234") === "***-**-1234"
  );
  check(
    "inline() preserves code shielding, arithmetic *, unbalanced **, and formatted links",
    inline("`***literal***` and `**a *b***`") ===
      "<code>***literal***</code> and <code>**a *b***</code>" &&
    inline("2 * 3 * 4") === "2 * 3 * 4" &&
    inline("**2 * 3 = 6**") === "<strong>2 * 3 = 6</strong>" &&
    inline("Identity (13%)** is **access**") === "Identity (13%)** is <strong>access</strong>" &&
    inline("**TKIP is the old WPA cipher") === "**TKIP is the old WPA cipher" &&
    inline("[**bold *it***](#log1) and [**`***code***`**](#log2)") ===
      '<a href="#log1"><strong>bold <em>it</em></strong></a> and <a href="#log2"><strong><code>***code***</code></strong></a>' &&
    inline("**See [Bayes](#ldeep-bayes) *now***") ===
      '<strong>See <a href="#ldeep-bayes">Bayes</a> <em>now</em></strong>'
  );
}
