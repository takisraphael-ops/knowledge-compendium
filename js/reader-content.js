// Pure render-time content deduplication, See-also parsing, and Recall Mode
// state helpers. Zero imports so tests and notes.js stay acyclic and state-free.

export const RECALL_MODE_KEY = "kc.recallMode.v1";

/** Strip markdown links, formatting, and punctuation into lowercase tokens. */
export function normalizeEchoText(str) {
  return String(str || "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[`*_~“”"'’()\[\]{}.,;:!?—–-]/g, " ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function echoTokens(str) {
  const clean = normalizeEchoText(str);
  if (!clean) return new Set();
  return new Set(clean.split(" ").filter((t) => t.length > 1 || /^\d$/.test(t)));
}

export function tokenJaccard(setA, setB) {
  if (!setA?.size || !setB?.size) return 0;
  let inter = 0;
  for (const t of setA) if (setB.has(t)) inter += 1;
  return inter / (setA.size + setB.size - inter);
}

/** True when two short text snippets are exact, substring, or near-duplicate echoes. */
export function isEchoText(a, b, { threshold = 0.65, minSubstr = 20, oneWay = false } = {}) {
  const na = normalizeEchoText(a);
  const nb = normalizeEchoText(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.length >= minSubstr && nb.includes(na)) return true;
  if (!oneWay && nb.length >= minSubstr && na.includes(nb)) return true;
  return tokenJaccard(echoTokens(na), echoTokens(nb)) >= threshold;
}

/** Extract individual bullet or statement lines from an Exam Tips markdown block. */
export function extractExamTipLines(examMd) {
  const out = [];
  for (const raw of String(examMd || "").replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (/^#{1,6}\s+/.test(line)) continue;
    if (/^[_—–-]{3,}$/.test(line)) continue;
    if (/^(?:\*\*)?See also:/i.test(line)) continue;
    if (line.startsWith("|") || line.startsWith("```") || line.startsWith(":::")) continue;
    const cleaned = line
      .replace(/^[-*•–]\s+/, "")
      .replace(/^\d+[.)]\s+/, "")
      .trim();
    if (cleaned) out.push(cleaned);
  }
  return out;
}

/**
 * Deduplicate Key Points against Exam Tips (keeping the exam-framed version)
 * and against earlier Key Points. Never mutates the input array.
 */
export function dedupeKeyPoints(keyPoints, examMd = "") {
  const rawList = Array.isArray(keyPoints)
    ? keyPoints.map((s) => String(s || "").trim()).filter(Boolean)
    : [];
  if (!rawList.length) return { items: [], droppedExam: 0, droppedWithin: 0 };
  const examItems = extractExamTipLines(examMd);
  const items = [];
  let droppedExam = 0;
  let droppedWithin = 0;
  for (const item of rawList) {
    const normItemLen = normalizeEchoText(item).length;
    if (examItems.some((tip) => isEchoText(item, tip, {
      oneWay: true,
      threshold: normItemLen > normalizeEchoText(tip).length * 1.4 ? 0.8 : 0.65,
    }))) {
      droppedExam += 1;
      continue;
    }
    if (items.some((prev) => isEchoText(item, prev))) {
      droppedWithin += 1;
      continue;
    }
    items.push(item);
  }
  return { items, droppedExam, droppedWithin };
}

/** Extract the first prose paragraph from markdown, skipping headings and fences. */
export function firstParagraphOf(md) {
  const lines = String(md || "").replace(/\r\n/g, "\n").split("\n");
  const buf = [];
  let inFence = false;
  for (const raw of lines) {
    const t = raw.trim();
    if (/^```/.test(t) || /^:::/.test(t)) {
      if (buf.length) break;
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (!t) {
      if (buf.length) break;
      continue;
    }
    if (/^#{1,6}\s+/.test(t) || /^@@/.test(t) || t.startsWith("|") || /^[-*•–]\s+/.test(t) || /^\d+[.)]\s+/.test(t)) {
      if (buf.length) break;
      continue;
    }
    buf.push(t);
  }
  return buf.join(" ").trim();
}

/** Suppress repeating the lead summary when it echoes the opening paragraph of the main body. */
export function shouldShowSummary(node, primaryBodyMd) {
  const summary = String(node?.summary || "").trim();
  if (!summary) return false;
  const first = firstParagraphOf(primaryBodyMd);
  if (!first) return true;
  return !isEchoText(summary, first);
}

/** Extract deduplicated node IDs referenced inside "**See also:**" markdown links. */
export function extractSeeAlsoIds(expandedMd) {
  const ids = [];
  const seen = new Set();
  for (const raw of String(expandedMd || "").replace(/\r\n/g, "\n").split("\n")) {
    const t = raw.trim();
    if (!/^(?:\*\*)?See also:/i.test(t)) continue;
    for (const m of t.matchAll(/\]\([^)]*#([A-Za-z0-9_-]+)\)/g)) {
      const id = m[1];
      if (!seen.has(id)) {
        seen.add(id);
        ids.push(id);
      }
    }
  }
  return ids;
}

/** Read persisted Recall Mode flag. Anything other than "1" defaults to false. */
export function readRecallMode(storage) {
  try {
    return storage?.getItem(RECALL_MODE_KEY) === "1";
  } catch {
    return false;
  }
}

/** Persist Recall Mode flag. Removing the key keeps storage tidy when disabled. */
export function writeRecallMode(storage, on) {
  try {
    if (on) storage?.setItem(RECALL_MODE_KEY, "1");
    else storage?.removeItem(RECALL_MODE_KEY);
  } catch { /* ignore */ }
}

/** Pure view-state calculation for Recall Mode on a topic page. */
export function recallPanelState({
  recallMode = false,
  revealedForId = null,
  nodeId = null,
  hasPractice = false,
} = {}) {
  const active = Boolean(recallMode);
  const revealed = Boolean(active && nodeId && revealedForId === nodeId);
  const bodyHidden = Boolean(active && !revealed);
  const showCue = Boolean(bodyHidden && !hasPractice);
  return { active, revealed, bodyHidden, showCue };
}

/** Build section jump items matching currently visible topic sections. */
export function buildJumpItems({ showExplanation, keyPointsHtml, studyParts, keyTermsHtml, hasSeeAlso, bodyHidden }) {
  const items = [];
  if (!bodyHidden) {
    if (showExplanation) items.push({ id: "panel-explanation", label: "Explanation" });
    if (keyPointsHtml) items.push({ id: "panel-key-points", label: "Key points" });
    if (studyParts?.exam) items.push({ id: "panel-exam-tips", label: "Exam tips" });
    if (studyParts?.memory) items.push({ id: "panel-memory-aids", label: "Memory aids" });
  }
  if (studyParts?.hasPractice) items.push({ id: "panel-practice", label: "Practice" });
  if (!bodyHidden) {
    if (keyTermsHtml) items.push({ id: "panel-key-terms", label: "Key terms" });
    if (hasSeeAlso) items.push({ id: "panel-see-also", label: "See also" });
  }
  return items;
}

/** Assemble the single collapsed Source notes disclosure HTML from pre-rendered parts. */
export function buildSourceNotesHtml({ label, open = false, drawerHasOwn = false, drawerHasFull = false, wordingBtn = "" }) {
  if (!drawerHasOwn && !drawerHasFull) return "";
  const ownPart = drawerHasOwn ? `${wordingBtn}<div id="your-notes-body" class="source-notes-own notes"></div>` : "";
  const fullPart = drawerHasFull
    ? `${drawerHasOwn ? `<div class="source-notes-subhead">Original document passage</div>` : ""}<div id="full-notes-body" class="full-notes-body notes"></div>`
    : "";
  return `<details id="panel-source-notes" class="source-notes full-notes"${open ? " open" : ""}>
    <summary class="source-notes-summary">${label}</summary>
    <div class="source-notes-content">${ownPart}${fullPart}</div>
  </details>`;
}

/** Assemble either Recall Mode stage + hidden study body or default editorial study flow. */
export function buildStudyFlowHtml({
  recall,
  hasPractice,
  practiceHtml,
  personalNote,
  explanationHtml,
  calloutStackHtml,
  sourceNotesHtml,
  keyTermsHtml,
  seeAlsoBlockHtml,
}) {
  if (!recall.active) {
    return `${explanationHtml}${calloutStackHtml}${personalNote}${sourceNotesHtml}${keyTermsHtml}${seeAlsoBlockHtml}`;
  }
  const cueOrPractice = hasPractice
    ? `<div class="study-stack recall-practice">${practiceHtml}</div>`
    : `<p class="recall-cue">Recall the key idea from the title before revealing.</p>`;
  const revCls = recall.revealed ? " is-revealed" : "";
  const revLabel = recall.revealed ? "Hide explanation" : "Reveal explanation";
  return `<div class="recall-stage">
      ${cueOrPractice}
      ${personalNote}
      <div class="recall-bar">
        <button type="button" class="recall-reveal-btn${revCls}" data-act="reveal-study" aria-expanded="${recall.revealed ? "true" : "false"}" aria-controls="panel-study-body">${revLabel}</button>
      </div>
    </div>
    <div id="panel-study-body" class="study-body"${recall.bodyHidden ? " hidden" : ""}>
      ${explanationHtml}${calloutStackHtml}${sourceNotesHtml}${keyTermsHtml}${seeAlsoBlockHtml}
    </div>`;
}
