import { renderPuzzleBlock } from "./puzzle.js";
import { hasExplodedParts } from "./exploded.js";
import { dedupeKeyPoints } from "./reader-content.js";
import {
  SITE, collectUntilHeading, escapeHtml, extractPracticePairs, formatInlineBold, inline,
  renderParagraph, renderTable, sanitizeOneSvg, splitRow, studyCalloutKind, wrapStudyCallout,
} from "./notes-markup.js";
export {
  escapeHtml, highlightTitle, formatInlineBold, setTermLinker,
  parseTermRuns, renderTermRuns, sanitizeDiagramSvg,
} from "./notes-markup.js";

function extractSvgChunks(raw) {
  const chunks = [];
  const re = /<svg\b[\s\S]*?<\/svg>/gi;
  let m;
  while ((m = re.exec(String(raw || "")))) chunks.push(m[0]);
  return chunks;
}

function wrapDiagramSvg(svgHtml) {
  const cls = (svgHtml.match(/class="([^"]*)"/) || [])[1] || "";
  const variant = /\bkc-diagram-narrow\b/.test(cls)
    ? "kc-diagram-narrow"
    : /\bkc-diagram-wide\b/.test(cls)
      ? "kc-diagram-wide"
      : "";
  const wrap = variant ? `kc-diagram-scroll ${variant}` : "kc-diagram-scroll";
  return `<div class="${wrap}">${svgHtml}</div>`;
}

const DIAGRAM_ZOOM_BTN = `<button type="button" class="kc-diagram-zoom" aria-label="Enlarge diagram"><svg class="kc-diagram-zoom-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><circle cx="6.5" cy="6.5" r="4" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M9.5 9.5 L13 13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg><span class="kc-diagram-zoom-label">Zoom</span></button>`;

function diagramSvgHtml(chunk) {
  // Browsers sanitize. The node selftest has no DOMParser, so it keeps SVG markup it already built.
  if (typeof DOMParser === "undefined") return /<svg\b/i.test(chunk) ? chunk : "";
  return sanitizeOneSvg(chunk);
}

function diagramSvgsFrom(raw) {
  return extractSvgChunks(raw).map(diagramSvgHtml).filter((html) => /<svg\b/i.test(html));
}

function diagramFigureHtml(svgs, className, captionHtml) {
  const extra = className ? ` ${className}` : "";
  const scrolls = svgs.map(wrapDiagramSvg).join("");
  const cap = captionHtml || "";
  return `<figure class="kc-diagram${extra}"><div class="kc-diagram-plate">${scrolls}</div><div class="kc-diagram-toolbar">${DIAGRAM_ZOOM_BTN}</div>${cap}</figure>`;
}

/** Framed diagram plate used by topic notes and PBQ figures. */
export function frameDiagramFigure(svgHtml, className = "") {
  const clean = String(svgHtml || "").trim();
  if (!clean) return "";
  const svgs = diagramSvgsFrom(clean);
  if (!svgs.length) return "";
  return diagramFigureHtml(svgs, className, "");
}

function renderDiagram(raw, caption) {
  const svgs = diagramSvgsFrom(raw);
  const cap = caption ? `<figcaption>${inline(caption)}</figcaption>` : "";
  if (!svgs.length) return cap ? `<p class="kc-diagram-fallback">${inline(caption)}</p>` : "";
  return diagramFigureHtml(svgs, svgs.some(hasExplodedParts) ? "kc-exploded" : "", cap);
}

/**
 * One Zoom control per diagram figure. Safe to call after every topic render:
 * a figure that already has a single toolbar control is left as it is.
 */
export function initDiagramZoom(root) {
  if (!root || typeof root.querySelectorAll !== "function" || typeof document === "undefined") return 0;
  const figures = [];
  if (typeof root.matches === "function" && root.matches("figure.kc-diagram")) figures.push(root);
  for (const figure of root.querySelectorAll("figure.kc-diagram")) figures.push(figure);
  const seen = new Set();
  let count = 0;
  for (const figure of figures) {
    if (seen.has(figure)) continue;
    seen.add(figure);
    count += ensureFigureZoom(figure);
  }
  return count;
}

function ensureFigureZoom(figure) {
  const plates = [...figure.querySelectorAll(":scope > .kc-diagram-plate")];
  if (!plates.length) return 0;
  const plate = plates[0];
  for (const extra of plates.slice(1)) {
    for (const scroll of [...extra.querySelectorAll(".kc-diagram-scroll")]) plate.appendChild(scroll);
    extra.remove();
  }
  let toolbar = figure.querySelector(":scope > .kc-diagram-toolbar");
  if (!toolbar) {
    toolbar = document.createElement("div");
    toolbar.className = "kc-diagram-toolbar";
  }
  if (plate.nextElementSibling !== toolbar) plate.insertAdjacentElement("afterend", toolbar);
  const buttons = [...figure.querySelectorAll("button.kc-diagram-zoom")];
  const keeper = buttons.find((btn) => toolbar.contains(btn)) || buttons[0] || null;
  if (keeper && !toolbar.contains(keeper)) toolbar.appendChild(keeper);
  for (const btn of buttons) {
    if (btn !== keeper) btn.remove();
  }
  for (const bar of [...figure.querySelectorAll(".kc-diagram-toolbar")]) {
    if (bar !== toolbar) bar.remove();
  }
  if (!toolbar.querySelector("button.kc-diagram-zoom")) toolbar.insertAdjacentHTML("beforeend", DIAGRAM_ZOOM_BTN);
  return 1;
}

function consumeDiagram(lines, i) {
  const trimmed = lines[i].trim();
  const open = trimmed.match(/^:::diagram(?:\s+|$)(.*)$/);
  if (!open) return null;
  const inner = [];
  let j = i + 1;
  while (j < lines.length && lines[j].trim() !== ":::") {
    inner.push(lines[j]);
    j++;
  }
  if (j < lines.length) j++;
  return { html: renderDiagram(inner.join("\n"), open[1].trim()), next: j };
}

function consumePuzzle(lines, i) {
  if (!/^:::puzzle\s*$/.test(lines[i].trim())) return null;
  const inner = [];
  let j = i + 1;
  while (j < lines.length && lines[j].trim() !== ":::") {
    inner.push(lines[j]);
    j++;
  }
  if (j < lines.length) j++;
  return { html: renderPuzzleBlock(inner.join("\n"), { sanitizeSvg: diagramSvgHtml }), next: j };
}

function consumeCodeFence(lines, i) {
  const open = lines[i].trim().match(/^```([A-Za-z0-9_+-]*)\s*$/);
  if (!open) return null;
  const lang = open[1].toLowerCase().replace(/[^a-z0-9_-]/g, "");
  const inner = [];
  let j = i + 1;
  while (j < lines.length && !/^```\s*$/.test(lines[j].trim())) {
    inner.push(lines[j]);
    j++;
  }
  if (j < lines.length) j++;
  const cls = lang ? ` class="language-${lang}"` : "";
  return { html: `<pre><code${cls}>${escapeHtml(inner.join("\n"))}</code></pre>`, next: j };
}

function renderBlocks(lines, opts = {}) {
  const html = [];
  let i = 0;
  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      i++;
      continue;
    }
    const fence = consumeCodeFence(lines, i);
    if (fence) {
      html.push(fence.html);
      i = fence.next;
      continue;
    }
    if (/^[_—–-]{8,}$/.test(trimmed)) {
      html.push('<hr class="notes-rule" />');
      i++;
      continue;
    }
    const diagram = consumeDiagram(lines, i);
    if (diagram) {
      html.push(diagram.html);
      i = diagram.next;
      continue;
    }
    const puzzle = consumePuzzle(lines, i);
    if (puzzle) {
      html.push(puzzle.html);
      i = puzzle.next;
      continue;
    }
    if (opts.studyCallouts !== false && /^\*\*Original wording\b/i.test(trimmed)) {
      const inner = [];
      let j = i + 1;
      while (j < lines.length) {
        const t = lines[j].trim();
        const h = t.match(/^(#{1,6})\s+(.*)$/);
        if (h && (studyCalloutKind(h[2]) || /^practice$/i.test(String(h[2]).replace(/[:.]+$/, "").trim()))) break;
        inner.push(lines[j]);
        j++;
      }
      const summary = inline(trimmed.replace(/^\*\*|\*\*$/g, "").replace(/\*\*/g, ""));
      html.push(`<details class="original-wording"><summary>${summary}</summary>${renderBlocks(inner, opts)}</details>`);
      i = j;
      continue;
    }
    const heading = trimmed.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      const kind = opts.studyCallouts === false ? "" : studyCalloutKind(heading[2]);
      if (kind) {
        const { inner, next } = collectUntilHeading(lines, i + 1, heading[1].length);
        html.push(wrapStudyCallout(kind, renderBlocks(inner, opts)));
        i = next;
        continue;
      }
      // h2/h3 under the page h1 (no skipped level); classes keep the old h3/h4 look.
      const deep = heading[1].length >= 4;
      const tag = deep ? "h3" : "h2";
      html.push(`<${tag} class="nh ${deep ? "nh-4" : "nh-3"}">${inline(heading[2])}</${tag}>`);
      i++;
      continue;
    }
    if (trimmed.startsWith("|")) {
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        rows.push(splitRow(lines[i]));
        i++;
      }
      html.push(renderTable(rows));
      continue;
    }
    if (/^[-*•–]\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^[-*•–]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•–]\s+/, ""));
        i++;
      }
      html.push(`<ul>${items.map((it) => `<li>${inline(it)}</li>`).join("")}</ul>`);
      continue;
    }
    const numbered = /^(?:\d+)\.(?:[✓✔]\s*|\s+)(.*)$/;
    if (numbered.test(trimmed)) {
      const items = [];
      while (i < lines.length && numbered.test(lines[i].trim())) {
        items.push(lines[i].trim().match(numbered)[1]);
        i++;
      }
      html.push(`<ol>${items.map((it) => `<li>${inline(it)}</li>`).join("")}</ol>`);
      continue;
    }
    html.push(renderParagraph(trimmed));
    i++;
  }
  return html.join("");
}

function renderSection(section, opts = {}) {
  const inner = renderBlocks(section.lines, opts);
  if (!section.label) return inner;
  return `<section class="src-block"><div class="src-label">${inline(section.label)}</div>${inner}</section>`;
}

/** Render compendium note text: @@ source blocks, headings, bullets, tables. */
export function renderNotes(text, opts = {}) {
  const lines = String(text || "").replace(/\u200b/g, "").replace(/\r\n/g, "\n").split("\n");
  const sections = [{ label: "", lines: [] }];
  for (const raw of lines) {
    const line = raw.replace(/\s+$/g, "");
    const mark = line.match(/^\s*@@\s*(.*)$/);
    if (mark) sections.push({ label: mark[1].trim(), lines: [] });
    else sections[sections.length - 1].lines.push(line);
  }
  return sections.map((section) => renderSection(section, opts)).join("");
}

export const EXPANDED_LABEL = "Expanded explanation (added by Grokimus)";

export const YOUR_NOTES_LABEL = "Your notes";
export const SOURCE_NOTES_LABEL = "Source notes";
export const SHOW_ORIGINAL = "Show original wording";
export const SHOW_TIDIED = "Show tidied version";

/** Original wording when present; falls back to tidy when text is absent or blank. */
export function originalWording(node) {
  const text = String(node?.text || "");
  const tidy = String(node?.tidy || "");
  return text.trim() ? text : tidy;
}

/** Prefer the tidied version when present; otherwise the original wording. */
export function displayNotes(node, showOriginal = false) {
  const tidy = String(node?.tidy || "");
  const text = originalWording(node);
  if (showOriginal) return text;
  return tidy.trim() ? tidy : text;
}

/** Show the "original wording" toggle only when text and tidy both exist and differ. */
export function hasOriginalToggle(node) {
  const tidy = String(node?.tidy || "").trim();
  const text = String(node?.text || "").trim();
  return !!(tidy && text && tidy !== text);
}

const KP_OWNER_HEADING = /^(?:#{1,3}\s*)?key\s*points?\s*:?\s*$/i;
const MD_HEADING = /^#{1,3}\s+\S/;

/** Remove an owner "Key Points" table or list from displayed notes so the box is not duplicated. */
export function stripOwnerKeyPointsSection(md) {
  const lines = String(md || "").replace(/\r\n/g, "\n").split("\n");
  const out = [];
  let i = 0;
  let removed = false;
  while (i < lines.length) {
    if (KP_OWNER_HEADING.test(lines[i].trim())) {
      removed = true;
      i += 1;
      let saw = false;
      while (i < lines.length) {
        const t = lines[i].trim();
        if (MD_HEADING.test(t) && !KP_OWNER_HEADING.test(t)) break;
        if (saw && t && !t.startsWith("|") && !/^[-*•–]\s+/.test(t) && !t.startsWith(">")) break;
        if (t) saw = true;
        i += 1;
      }
      continue;
    }
    out.push(lines[i]);
    i += 1;
  }
  return { text: out.join("\n").replace(/\n{3,}/g, "\n\n").trim(), removed };
}

export function renderYourNotes(node, showOriginal = false) {
  let body = displayNotes(node, showOriginal);
  // When the Key points box was derived from the owner's table, do not show that table twice.
  // Original wording (showOriginal) still includes it in full.
  if (!showOriginal && node?.keyPointsFromOwner && body) {
    const stripped = stripOwnerKeyPointsSection(body);
    if (stripped.removed) body = stripped.text;
  }
  // Owner notes keep ordinary headings; official Exam tips / Memory aids live in the study stack.
  return body ? renderNotes(body, { studyCallouts: false }) : "";
}

const STUDY_HEADING_RE = /^###\s+(Exam tips|Exam point|Exam clue|Memory aids|Practice)\s*$/gim;

/** Split a Grokimus expanded note into the teaching lead and study layers. */
export function splitExpanded(text) {
  const src = String(text || "").replace(/\r\n/g, "\n");
  const headings = [];
  const re = new RegExp(STUDY_HEADING_RE.source, "gim");
  let m;
  while ((m = re.exec(src))) {
    headings.push({ name: m[1].toLowerCase(), start: m.index, headEnd: m.index + m[0].length });
  }
  const out = { lead: src, exam: "", memory: "", practice: "" };
  if (!headings.length) return out;
  out.lead = src.slice(0, headings[0].start).replace(/\s+$/, "\n");
  const keyOf = (n) => (n.startsWith("exam") ? "exam" : n.startsWith("memory") ? "memory" : "practice");
  for (let i = 0; i < headings.length; i++) {
    const end = i + 1 < headings.length ? headings[i + 1].start : src.length;
    out[keyOf(headings[i].name)] = src.slice(headings[i].headEnd, end).replace(/^\n+/, "").replace(/\s+$/, "\n");
  }
  return out;
}

function splitPractice(body) {
  const lines = String(body || "").replace(/\r\n/g, "\n").split("\n");
  const isAnswers = (line) => /^(?:#{1,6}\s+)?\*{0,2}Answers\*{0,2}\s*$/i.test(line.trim());
  const isSeeAlso = (line) => /^(?:\*\*)?See also:/i.test(line.trim());
  const idx = lines.findIndex(isAnswers);
  if (idx < 0) return { questions: body, answers: "", after: "" };
  const questions = lines.slice(0, idx).join("\n");
  const rest = lines.slice(idx + 1);
  const see = rest.findIndex(isSeeAlso);
  if (see < 0) return { questions, answers: rest.join("\n"), after: "" };
  return { questions, answers: rest.slice(0, see).join("\n"), after: rest.slice(see).join("\n") };
}

function peelSeeAlso(body) {
  const lines = String(body || "").replace(/\r\n/g, "\n").split("\n");
  const isSeeAlso = (line) => /^(?:\*\*)?See also:/i.test(line.trim());
  const see = lines.findIndex(isSeeAlso);
  if (see < 0) return { body: body || "", seeAlso: "" };
  return {
    body: lines.slice(0, see).join("\n").replace(/\s+$/, "\n"),
    seeAlso: lines.slice(see).join("\n"),
  };
}

function renderPractice(body) {
  if (!String(body || "").trim()) return { html: "", seeAlso: "" };
  const { questions, answers, after } = splitPractice(body);
  const parsed = answers.trim() ? extractPracticePairs(questions, answers) : null;
  if (parsed && parsed.pairs.length) {
    const introHtml = parsed.intro ? renderNotes(parsed.intro) : "";
    const itemsHtml = parsed.pairs.map((pair) => (
      `<details class="practice-item"><summary class="practice-q"><span class="practice-num">${pair.n}.</span><span class="practice-q-text">${inline(pair.q)}</span></summary><div class="practice-a notes">${renderNotes(pair.a)}</div></details>`
    )).join("");
    const html = `<section id="panel-practice" class="study-callout study-callout-practice"><div class="practice-head"><div class="study-callout-label">Practice</div><button type="button" class="practice-toggle-all" data-act="practice-toggle-all" aria-expanded="false">Reveal all</button></div>${introHtml}<div class="practice-list">${itemsHtml}</div></section>`;
    return { html, seeAlso: after };
  }
  const qHtml = questions.trim() ? renderNotes(questions) : "";
  const aHtml = answers.trim()
    ? `<details class="practice-answers"><summary>Show answers</summary><div class="practice-answers-body">${renderNotes(answers)}</div></details>`
    : "";
  const html = `<section id="panel-practice" class="study-callout study-callout-practice"><div class="study-callout-label">Practice</div>${qHtml}${aHtml}</section>`;
  return { html, seeAlso: after };
}

/** Teaching lead only (before Exam tips). Rendered open as calm editorial prose. */
export function renderLead(node) {
  const { lead } = splitExpanded(node?.expanded || "");
  if (!lead.trim()) return "";
  return `<div class="explanation-prose notes">${renderNotes(lead)}</div>`;
}

/** Expanded explanation only (kept for back-compat). */
export function renderExpanded(node) {
  return renderLead(node);
}

/** Back-compat: depth box is the teaching lead only. */
export function renderDepth(node) {
  return renderLead(node);
}

/** Individual study layer fragments so Recall Mode can place Practice above the hidden body. */
export function renderStudyParts(node) {
  const parts = splitExpanded(node?.expanded || "");
  const examPeeled = peelSeeAlso(parts.exam);
  const memPeeled = peelSeeAlso(parts.memory);
  const exam = examPeeled.body.trim() ? wrapStudyCallout("exam", renderNotes(examPeeled.body)) : "";
  const memory = memPeeled.body.trim() ? wrapStudyCallout("memory", renderNotes(memPeeled.body)) : "";
  const prac = renderPractice(parts.practice);
  const seeSrc = [prac.seeAlso, memPeeled.seeAlso, examPeeled.seeAlso].find((s) => String(s || "").trim()) || "";
  let seeAlso = seeSrc.trim() ? renderNotes(seeSrc) : "";
  if (seeAlso && !seeAlso.includes("see-also-block")) {
    seeAlso = `<section id="panel-see-also" class="see-also-block" aria-label="See also">${seeAlso}</section>`;
  }
  return { exam, memory, practice: prac.html, seeAlso, hasPractice: Boolean(prac.html) };
}

/** Exam tips, Memory aids and Practice, always visible in the panel flow. */
export function renderStudyLayers(node) {
  const { exam, memory, practice, seeAlso } = renderStudyParts(node);
  if (!exam && !memory && !practice && !seeAlso) return "";
  return `<div class="study-stack">${exam}${memory}${practice}</div>${seeAlso}`;
}

export const FULL_NOTES_LABEL = "Full notes (from your original document)";

function normWs(s) {
  return String(s || "")
    .replace(/[\u200b\u200c\u200d\ufeff]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function ownHaystack(node, doc) {
  const text = originalWording(node);
  if (!text.trim()) return "";
  const parts = text.replace(/\r\n/g, "\n").split("\n");
  const blocks = [{ doc: "", lines: [] }];
  for (const line of parts) {
    const mark = line.match(/^\s*@@\s*(.*)$/);
    if (mark) blocks.push({ doc: mark[1].trim().toLowerCase(), lines: [] });
    else blocks[blocks.length - 1].lines.push(line);
  }
  const wanted = (doc || "").toLowerCase();
  const chosen = [];
  for (const b of blocks) {
    if (!wanted || !b.doc || b.doc.includes(wanted) || wanted.includes(b.doc.slice(0, 12))) {
      chosen.push(b.lines.join("\n"));
    }
  }
  const body = (chosen.length ? chosen : [text]).join("\n");
  return normWs(body).toLowerCase();
}

function shouldHighlightLine(line, hay) {
  const n = normWs(line);
  if (n.length < 32 || !hay) return false;
  return hay.includes(n.slice(0, 80).toLowerCase());
}

/** Render a stored source section, highlighting the topic's own passage when it is only part of the section. */
export function renderFullNotes(sections, node, docLabel) {
  if (!sections || !sections.length) return "";
  return sections.map((sec) => {
    const name = docLabel ? docLabel(sec.doc) : sec.doc;
    const title = sec.title ? ` — ${sec.title}` : "";
    const hay = ownHaystack(node, name || sec.doc);
    const lines = String(sec.text || "").replace(/\r\n/g, "\n").split("\n");
    const marks = new Set();
    if (hay.length >= 32) {
      lines.forEach((ln, i) => { if (shouldHighlightLine(ln, hay)) marks.add(i); });
    }
    const usable = marks.size > 0 && marks.size < Math.max(3, Math.floor(lines.length * 0.8));
    const body = usable ? renderNotesHighlighted(lines, marks) : renderNotes(sec.text, { studyCallouts: false });
    const hint = usable
      ? `<p class="full-notes-hint">Highlighted text is the passage this topic was taken from.</p>`
      : "";
    return `<section class="full-notes-section"><div class="full-notes-doc">${escapeHtml(name || "Source")}${escapeHtml(title)}</div>${hint}${body}</section>`;
  }).join("");
}

function renderNotesHighlighted(lines, marks) {
  return renderBlocksHighlighted(lines, marks);
}

function wrapInline(s, on) {
  const inner = inline(s);
  return on ? `<mark class="own-passage">${inner}</mark>` : inner;
}

function renderBlocksHighlighted(lines, marks) {
  const html = [];
  let i = 0;
  while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed) { i++; continue; }
    const fence = consumeCodeFence(lines, i);
    if (fence) { html.push(fence.html); i = fence.next; continue; }
    if (/^[_—–-]{8,}$/.test(trimmed)) { html.push('<hr class="notes-rule" />'); i++; continue; }
    const diagram = consumeDiagram(lines, i);
    if (diagram) { html.push(diagram.html); i = diagram.next; continue; }
    const puzzle = consumePuzzle(lines, i);
    if (puzzle) { html.push(puzzle.html); i = puzzle.next; continue; }
    const heading = trimmed.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      const kind = studyCalloutKind(heading[2]);
      if (kind) {
        const start = i + 1;
        const { inner, next } = collectUntilHeading(lines, start, heading[1].length);
        const shifted = new Set();
        for (const idx of marks) if (idx >= start && idx < next) shifted.add(idx - start);
        html.push(wrapStudyCallout(kind, renderBlocksHighlighted(inner, shifted)));
        i = next;
        continue;
      }
      // h2/h3 under the page h1 (no skipped level); classes keep the old h3/h4 look.
      const deep = heading[1].length >= 4;
      const tag = deep ? "h3" : "h2";
      html.push(`<${tag} class="nh ${deep ? "nh-4" : "nh-3"}">${inline(heading[2])}</${tag}>`);
      i++;
      continue;
    }
    if (trimmed.startsWith("|")) {
      const rows = [];
      const start = i;
      while (i < lines.length && lines[i].trim().startsWith("|")) { rows.push(lines[i]); i++; }
      const table = renderTable(rows.map((r) => {
        let s = r.trim();
        if (s.startsWith("|")) s = s.slice(1);
        if (s.endsWith("|")) s = s.slice(0, -1);
        return s.split("|").map((c) => c.trim());
      }));
      const on = Array.from({ length: i - start }, (_, k) => marks.has(start + k)).some(Boolean);
      html.push(on ? `<div class="own-passage-block">${table}</div>` : table);
      continue;
    }
    if (/^[-*•–]\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^[-*•–]\s+/.test(lines[i].trim())) {
        const on = marks.has(i);
        items.push(`<li>${wrapInline(lines[i].trim().replace(/^[-*•–]\s+/, ""), on)}</li>`);
        i++;
      }
      html.push(`<ul>${items.join("")}</ul>`);
      continue;
    }
    const numbered = /^(?:\d+)\.(?:[✓✔]\s*|\s+)(.*)$/;
    if (numbered.test(trimmed)) {
      const items = [];
      while (i < lines.length && numbered.test(lines[i].trim())) {
        const on = marks.has(i);
        items.push(`<li>${wrapInline(lines[i].trim().match(numbered)[1], on)}</li>`);
        i++;
      }
      html.push(`<ol>${items.join("")}</ol>`);
      continue;
    }
    const blockH = renderParagraph(trimmed);
    html.push(marks.has(i) ? `<div class="own-passage-block">${blockH}</div>` : blockH);
    i++;
  }
  return html.join("");
}

const KEY_TERMS_LABEL = "Key terms";

/** Compact Key terms block. Always rendered in the open panel, never behind More depth. */
export function renderKeyTerms(node) {
  const items = Array.isArray(node?.keyTerms) ? node.keyTerms : [];
  if (!items.length) return "";
  const rows = items.map((item) => {
    const term = escapeHtml(item.term || "");
    const def = formatInlineBold(item.def || "");
    const id = String(item.link || "").trim().replace(/^#/, "");
    const name = id
      ? `<a class="key-term-link" href="${SITE}/#${escapeHtml(id)}">${term}</a>`
      : `<span class="key-term-name">${term}</span>`;
    return `<div class="key-term"><dt>${name}</dt><dd>${def}</dd></div>`;
  }).join("");
  const isMobile = typeof window !== "undefined" && window.matchMedia("(max-width: 700px)").matches;
  const startOpen = items.length <= 4 && !isMobile;
  const label = `${KEY_TERMS_LABEL} (${items.length})`;
  return `<details id="panel-key-terms" class="key-terms"${startOpen ? " open" : ""}>
    <summary class="key-terms-label">${label}</summary>
    <dl class="key-terms-list">${rows}</dl>
  </details>`;
}

/** Un-boxed editorial Key points list with render-time echo deduplication against Exam tips. */
export function renderKeyPoints(node) {
  const { items } = dedupeKeyPoints(node?.keyPoints, splitExpanded(node?.expanded || "").exam);
  if (!items.length) return "";
  const lis = items.map((s) => `<li>${inline(s)}</li>`).join("");
  const note = node?.keyPointsFromOwner
    ? `<p class="key-points-note">Drawn from the Key Points table in your notes on this page.</p>`
    : "";
  return `<section id="panel-key-points" class="key-points-section">
    <h2 class="section-eyebrow" data-toc-skip>Key points</h2>
    <ul class="key-points-list">${lis}</ul>
    ${note}
  </section>`;
}
