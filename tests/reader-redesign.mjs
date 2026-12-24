// Self-tests for the Global Learning-First Reader Redesign:
// render-time echo deduplication, no-expanded fallback, Recall Mode state,
// static wiring checks, and real-corpus checks on c5 & c45a.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { check, root } from "./harness.mjs";
import { parsePracticePairs } from "../js/cards.js";
import { b64ToBytes, decryptJson, deriveKey } from "../js/crypto.js";
import {
  hasOriginalToggle,
  renderKeyPoints,
  renderLead,
  renderStudyLayers,
  renderStudyParts,
  renderYourNotes,
  splitExpanded,
} from "../js/notes.js";
import {
  RECALL_MODE_KEY,
  dedupeKeyPoints,
  extractSeeAlsoIds,
  firstParagraphOf,
  isEchoText,
  normalizeEchoText,
  readRecallMode,
  recallPanelState,
  shouldShowSummary,
  writeRecallMode,
} from "../js/reader-content.js";

export async function runReaderRedesign() {
  // 1. Echo normalization & matching
  check(
    "normalizeEchoText strips markdown, links, and punctuation",
    normalizeEchoText("Check **the** [first match](https://example.com/#c1) — always!") ===
      "check the first match always"
  );
  check(
    "isEchoText detects exact, truncated substring, and high-Jaccard overlap without flagging distinct text",
    isEchoText("First match wins immediately.", "first match wins immediately") &&
    isEchoText(
      "Unmatched traffic hits the implicit deny at the end of the list",
      "Unmatched traffic hits the implicit deny at the end of the list, so visibility matters."
    ) &&
    isEchoText(
      "Entries are checked from the top down and the first match is applied",
      "Entries are checked from the top down; the first match is applied and later lines ignored"
    ) &&
    !isEchoText(
      "TCP uses a three-way handshake before sending application data",
      "UDP is connectionless and sends datagrams without handshake overhead"
    )
  );

  // 2. Key Points deduplication against Exam Tips and internal duplicates
  const rawKps = [
    "Entries are checked **from the top down**. The **first match** is applied.",
    "Entries are checked from the top down and first match is applied.",
    "Unmatched traffic hits the implicit deny at the bottom",
    "Order matters: a broad permit any placed early defeats later deny rules.",
    "Order matters because a broad permit any placed early defeats later deny rules.",
  ];
  const examMd = [
    "- Entries are checked **from the top down**. The **first match** is applied; later lines are ignored.",
    "- Unmatched traffic hits the implicit deny at the bottom of the ACL.",
  ].join("\n");
  const deduped = dedupeKeyPoints(rawKps, examMd);
  check(
    "dedupeKeyPoints drops Exam Tips echoes and internal duplicates without mutating input",
    rawKps.length === 5 &&
    deduped.droppedExam === 3 &&
    deduped.droppedWithin === 1 &&
    deduped.items.length === 1 &&
    deduped.items[0].startsWith("Order matters:")
  );
  const asymmetric = dedupeKeyPoints(
    [
      "Always enforce MFA with phishing-resistant passkeys and conditional access policies for privileged accounts.",
      "Use strong passwords across every single internal system",
    ],
    "- Enforce MFA with phishing-resistant passkeys.\n- Use strong passwords across every single internal system."
  );
  check(
    "dedupeKeyPoints keeps longer Key Point with extra detail instead of dropping on short Exam Tip substring",
    asymmetric.items.length === 1 &&
    asymmetric.items[0].includes("conditional access policies")
  );
  const fullyEchoedHtml = renderKeyPoints({
    id: "echo-only",
    keyPoints: ["Entries are checked from the top down. The first match is applied."],
    expanded: "### Exam tips\n- Entries are checked from the top down. The first match is applied.",
  });
  check("renderKeyPoints hides empty section when all bullets are echoes", fullyEchoedHtml === "");

  // 3. Summary echo suppression + no-expanded fallback
  check(
    "firstParagraphOf skips headings and fences",
    firstParagraphOf("### Heading\n```text\ncode\n```\n\nActual opening sentence.\nSecond line.") ===
      "Actual opening sentence. Second line."
  );
  check(
    "shouldShowSummary suppresses echoed lead and keeps distinct summary",
    !shouldShowSummary(
      { summary: "Active Directory is Microsoft's directory service for Windows domains." },
      "**Active Directory** is Microsoft's directory service for Windows domains and identity."
    ) &&
    shouldShowSummary(
      { summary: "ACLs evaluate requests sequentially against permit or deny rules." },
      "Network ACLs are applied inbound or outbound on an interface, so direction matters."
    )
  );
  const noExpandedNode = {
    id: "fallback-1",
    title: "Legacy note",
    summary: "DNS translates human-readable hostnames into IP addresses across networks.",
    tidy: "DNS translates human-readable hostnames into IP addresses across networks.\n\nCaching cuts lookup latency.",
    text: "DNS translates human-readable hostnames into IP addresses across networks.\nCaching cuts lookup latency.",
    expanded: "",
  };
  check(
    "node with no expanded body falls back to open tidy prose with wording toggle and suppresses duplicate summary",
    renderLead(noExpandedNode) === "" &&
    renderYourNotes(noExpandedNode, false).includes("Caching cuts lookup latency.") &&
    hasOriginalToggle(noExpandedNode) === true &&
    shouldShowSummary(noExpandedNode, noExpandedNode.tidy) === false
  );

  // 4. See-also ID extraction + parsePracticePairs parity
  check(
    "extractSeeAlsoIds extracts unique node IDs from See also links",
    extractSeeAlsoIds(
      "Lead.\n\n**See also:** [One](https://example.com/#c4), [Two](https://example.com/#c6), [Dup](https://example.com/#c4)."
    ).join(",") === "c4,c6"
  );
  const sampleExp = [
    "Intro paragraph.",
    "### Exam tips",
    "- Check logs before rebooting.",
    "### Practice",
    "1. What does 4625 record?",
    "2. What does 1102 record?",
    "**Answers**",
    "1. Failed logon.",
    "2. Audit log cleared.",
  ].join("\n");
  const beforePairs = parsePracticePairs(sampleExp);
  const parts = renderStudyParts({ expanded: sampleExp });
  const combined = renderStudyLayers({ expanded: sampleExp });
  const afterPairs = parsePracticePairs(sampleExp);
  check(
    "renderStudyParts and renderStudyLayers preserve parsePracticePairs identically",
    parts.hasPractice === true &&
    Boolean(parts.exam) &&
    combined.includes('id="panel-practice"') &&
    JSON.stringify(beforePairs) === JSON.stringify(afterPairs) &&
    afterPairs.items.length === 2
  );

  // 5. Recall Mode persistence & state transitions
  const mem = new Map();
  const fakeStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };
  const throwing = {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("blocked"); },
    removeItem() { throw new Error("blocked"); },
  };
  check("Recall Mode defaults to false and tolerates blocked storage", readRecallMode(fakeStorage) === false && readRecallMode(throwing) === false);
  writeRecallMode(fakeStorage, true);
  check("Recall Mode persists under kc.recallMode.v1", mem.get(RECALL_MODE_KEY) === "1" && readRecallMode(fakeStorage) === true);
  writeRecallMode(fakeStorage, false);
  check("Turning Recall Mode off clears kc.recallMode.v1", !mem.has(RECALL_MODE_KEY) && readRecallMode(fakeStorage) === false);

  const sOff = recallPanelState({ recallMode: false, revealedForId: null, nodeId: "c5", hasPractice: true });
  const sHiddenWithPrac = recallPanelState({ recallMode: true, revealedForId: null, nodeId: "c5", hasPractice: true });
  const sHiddenNoPrac = recallPanelState({ recallMode: true, revealedForId: null, nodeId: "c1", hasPractice: false });
  const sRevealed = recallPanelState({ recallMode: true, revealedForId: "c5", nodeId: "c5", hasPractice: true });
  const sNextTopic = recallPanelState({ recallMode: true, revealedForId: "c5", nodeId: "c45a", hasPractice: true });
  check(
    "recallPanelState hides body until revealed, shows cue without Practice, and resets reveal on next topic",
    !sOff.active && !sOff.bodyHidden &&
    sHiddenWithPrac.bodyHidden && !sHiddenWithPrac.showCue &&
    sHiddenNoPrac.bodyHidden && sHiddenNoPrac.showCue &&
    sRevealed.revealed && !sRevealed.bodyHidden && !sRevealed.showCue &&
    sNextTopic.active && !sNextTopic.revealed && sNextTopic.bodyHidden
  );

  // 6. Static wiring checks
  const panelSrc = await readFile(join(root, "js/topic-panel.js"), "utf8");
  const readerContentSrc = await readFile(join(root, "js/reader-content.js"), "utf8");
  const personalSrc = await readFile(join(root, "js/personal-notes.js"), "utf8");
  const readerCss = await readFile(join(root, "css/reader.css"), "utf8");
  check(
    "topic-panel removes duplicate crumbs and More depth button, adds Recall mode and Source notes",
    !panelSrc.includes('class="crumbs"') &&
    !panelSrc.includes("More depth") &&
    !panelSrc.includes('data-act="depth"') &&
    panelSrc.includes('data-act="toggle-recall"') &&
    (panelSrc + readerContentSrc).includes('data-act="reveal-study"') &&
    (panelSrc + readerContentSrc).includes('id="panel-source-notes"')
  );
  check(
    "My Notes placeholder updated for guided active recall",
    personalSrc.includes("Explain this in your own words, or log a mock-exam trap…")
  );
  check(
    "wide-desktop CSS hides duplicate jump bar, Key terms, and See also blocks",
    readerCss.includes(".panel-top .jump-bar { display: none; }") &&
    readerCss.includes(".panel-main .key-terms,") &&
    readerCss.includes(".panel-main .see-also-block { display: none; }")
  );

  // 7. Real-corpus checks on c5 and c45a when KC_PASSPHRASE or KC_PASSPHRASE1 is set
  const pass = process.env.KC_PASSPHRASE || process.env.KC_PASSPHRASE1 || "";
  if (pass) {
    const idxFile = JSON.parse(await readFile(join(root, "data/index.json"), "utf8"));
    const key = await deriveKey(pass, b64ToBytes(idxFile.kdf.salt), idxFile.kdf.iterations, false);
    const cyberEntry = idxFile.branches.find((b) => b.id === "cybersecurity");
    const enc = JSON.parse(await readFile(join(root, "data", cyberEntry.file), "utf8"));
    const data = await decryptJson(key, enc, cyberEntry.id);
    const nodes = Array.isArray(data) ? data : data.nodes;

    const c5 = nodes.find((n) => n.id === "c5");
    const c5Dedup = c5 ? dedupeKeyPoints(c5.keyPoints, splitExpanded(c5.expanded || "").exam) : null;
    const c5KpHtml = c5 ? renderKeyPoints(c5) : "";
    const c5LeadHtml = c5 ? renderLead(c5) : "";
    const c5Pairs = c5 ? parsePracticePairs(c5.expanded || "") : { items: [] };
    check(
      "real node c5 deduplicates Exam Tips echoes, un-boxes prose, keeps depth open, and preserves Practice pairs",
      Boolean(c5) &&
      c5.keyPoints.length === 5 &&
      c5Dedup.items.length === 3 &&
      (c5KpHtml.match(/<li>/g) || []).length === 3 &&
      c5KpHtml.includes('class="key-points-section"') &&
      !c5KpHtml.includes("study-callout-keypoints") &&
      !c5KpHtml.includes("so it") &&
      c5LeadHtml.includes('class="explanation-prose notes"') &&
      !c5LeadHtml.includes("expanded-block") &&
      c5Pairs.items.length === 3
    );

    const c45a = nodes.find((n) => n.id === "c45a");
    const c45aLeadHtml = c45a ? renderLead(c45a) : "";
    const c45aKpHtml = c45a ? renderKeyPoints(c45a) : "";
    const c45aPairs = c45a ? parsePracticePairs(c45a.expanded || "") : { items: [] };
    check(
      "real node c45a shows open terminal log walkthrough, preserves 3 Key Points, and keeps 3 Practice pairs",
      Boolean(c45a) &&
      c45aLeadHtml.includes("<pre><code") &&
      c45aLeadHtml.includes('class="explanation-prose notes"') &&
      (c45aKpHtml.match(/<li>/g) || []).length === 3 &&
      c45aPairs.items.length === 3
    );
  }
}
