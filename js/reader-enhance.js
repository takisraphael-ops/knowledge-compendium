// Pure helpers and DOM enhancers for Reader Polish v2 + Diagram Lightbox:
// semantic study bands, reading-time & topic meta strip, scroll-spy diagram
// anchors, Zen / Focus Mode state, sibling Prev/Next resolution, and zoom steps.
//
// Layering rule: imports only ./notes-markup.js and ./cards.js (zero state.js).

import { parsePracticePairs } from "./cards.js";
import { escapeHtml } from "./notes-markup.js";

export const ZEN_MODE_KEY = "kc.zenMode.v1";
export const LIGHTBOX_ZOOMS = Object.freeze([100, 150, 200, 250]);

// === Zen / Focus Mode =======================================================

export function readZenMode(storage) {
  try {
    return storage?.getItem(ZEN_MODE_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeZenMode(storage, on) {
  const active = Boolean(on);
  try {
    if (active) storage?.setItem(ZEN_MODE_KEY, "1");
    else storage?.removeItem(ZEN_MODE_KEY);
  } catch { /* ignore */ }
  return active;
}

export function applyZenMode(active, { doc = typeof document !== "undefined" ? document : null, panelEl = null, exitBtn = null } = {}) {
  const on = Boolean(active);
  if (doc?.body?.classList) {
    doc.body.classList.toggle("kc-zen-mode", on);
  }
  const toggles = panelEl?.querySelectorAll?.(".zen-toggle") || [];
  for (const btn of toggles) {
    btn.classList.toggle("on", on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
  }
  if (exitBtn) {
    exitBtn.hidden = !on;
  }
  return on;
}

// === Reading Time & Topic Meta Strip ========================================

function stripNonProseMarkup(raw) {
  return String(raw || "")
    .replace(/:::diagram\b[\s\S]*?:::/gi, " ")
    .replace(/:::puzzle\b[\s\S]*?:::/gi, " ")
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/```[a-z0-9_-]*\s*/gi, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^[#>*\s|-]+$/gm, " ")
    .replace(/[*_`~#]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function countReadableWords(text) {
  const clean = stripNonProseMarkup(text);
  if (!clean) return 0;
  const matches = clean.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu);
  return matches ? matches.length : 0;
}

export function estimateReadMinutes(text, wpm = 220) {
  const words = countReadableWords(text);
  if (words === 0) return 0;
  const rate = Number(wpm) > 0 ? Number(wpm) : 220;
  return Math.max(1, Math.round(words / rate));
}

function countBlocks(texts, re) {
  let total = 0;
  for (const t of texts) {
    const src = String(t || "");
    if (!src) continue;
    const matches = src.match(re);
    if (matches) total += matches.length;
  }
  return total;
}

function countGlossaryTerms(node) {
  const title = String(node?.title || "");
  const id = String(node?.id || "");
  if (!/\bglossary\b/i.test(title) && !/^(?:g-|gloss)/i.test(id)) return 0;
  const src = String(node?.expanded || node?.tidy || node?.text || "");
  if (!src.trim()) return 0;
  const h3s = src.match(/^###\s+\S+/gm);
  if (h3s?.length) return h3s.length;
  const rows = src.split(/\r?\n/).filter((line) => {
    const t = line.trim();
    if (!t.startsWith("|")) return false;
    if (/^\|\s*[-:]+(?:\s*\|\s*[-:]+)*\s*\|?$/.test(t)) return false;
    return true;
  });
  return rows.length > 1 ? rows.length - 1 : 0;
}

export function computeTopicMeta(node, { childCount = 0, backlinkCount = 0 } = {}) {
  if (!node) {
    return {
      words: 0,
      readMinutes: 0,
      diagramCount: 0,
      puzzleCount: 0,
      practiceCount: 0,
      childCount: 0,
      glossTerms: 0,
      backlinkCount: 0,
      pills: [],
    };
  }
  const hasExpanded = Boolean(String(node.expanded || "").trim());
  const mainBody = hasExpanded ? node.expanded : (node.tidy || node.text || "");
  const proseParts = [
    node.summary || "",
    Array.isArray(node.keyPoints) ? node.keyPoints.join(" ") : "",
    mainBody,
  ].join("\n\n");

  const words = countReadableWords(proseParts);
  const readMinutes = words > 0 ? Math.max(1, Math.round(words / 220)) : 0;

  const sources = hasExpanded ? [node.expanded] : [node.tidy || "", node.text || ""];
  const diagramCount = countBlocks(sources, /^:::diagram\b/gm);
  const puzzleCount = countBlocks(sources, /^:::puzzle\b/gm);
  const practiceCount = parsePracticePairs(node.expanded || "").items.length;
  const kids = Math.max(0, Number(childCount) || 0);
  const glossTerms = countGlossaryTerms(node);
  const refs = Math.max(0, Number(backlinkCount) || 0);

  const pills = [];
  if (readMinutes > 0) {
    pills.push({ kind: "read", label: `~${readMinutes} min read` });
  }
  if (diagramCount > 0) {
    pills.push({ kind: "diagrams", label: `${diagramCount} ${diagramCount === 1 ? "diagram" : "diagrams"}` });
  }
  if (puzzleCount > 0) {
    pills.push({ kind: "labs", label: `${puzzleCount} ${puzzleCount === 1 ? "interactive lab" : "interactive labs"}` });
  }
  if (practiceCount > 0) {
    pills.push({ kind: "practice", label: `${practiceCount} practice ${practiceCount === 1 ? "Q" : "Qs"}` });
  }
  if (kids > 0) {
    pills.push({ kind: "topics", label: `${kids} ${kids === 1 ? "topic" : "topics"}` });
  }
  if (glossTerms > 0) {
    pills.push({ kind: "terms", label: `${glossTerms} ${glossTerms === 1 ? "term" : "terms"}` });
  }
  if (refs > 0) {
    pills.push({ kind: "backlinks", label: `${refs} ${refs === 1 ? "backlink" : "backlinks"}`, target: "kc-backlinks" });
  }

  return { words, readMinutes, diagramCount, puzzleCount, practiceCount, childCount: kids, glossTerms, backlinkCount: refs, pills };
}

export function renderTopicMetaHtml(meta) {
  const pills = meta?.pills;
  if (!Array.isArray(pills) || !pills.length) return "";
  const items = pills
    .map((p) => (p.target
      ? `<button type="button" class="kc-meta-pill kc-meta-pill-btn kc-meta-${escapeHtml(p.kind)}" data-act="jump" data-target="${escapeHtml(p.target)}">${escapeHtml(p.label)}</button>`
      : `<span class="kc-meta-pill kc-meta-${escapeHtml(p.kind)}">${escapeHtml(p.label)}</span>`))
    .join("");
  return `<div class="kc-topic-meta" aria-label="Topic details">${items}</div>`;
}

// === Semantic Study Section Cards (DOM post-processing) =====================

const WORKED_HEADING_RE = /^worked\s+examples?\b/i;

function isWorkedStop(el, headTag) {
  if (!el || el.nodeType !== 1) return false;
  const tag = el.tagName;
  if (tag === "H1" || tag === "H2" || tag === "SECTION" || tag === "HR") return true;
  if (headTag === "H3" && tag === "H3") return true;
  if (el.matches?.(".study-callout, .kc-study-band, .subhead, .backlinks, .topic-pager, #panel-practice, .see-also-block")) {
    return true;
  }
  return false;
}

export function enhanceStudyBands(panelEl) {
  if (!panelEl || typeof panelEl.querySelectorAll !== "function" || typeof document === "undefined") {
    return { worked: 0, tips: 0, memory: 0 };
  }
  let worked = 0;
  let tips = 0;
  let memory = 0;

  for (const callout of panelEl.querySelectorAll(".study-callout-exam")) {
    if (callout.dataset.kcBand === "1") continue;
    callout.classList.add("kc-study-band", "kc-band-tips");
    callout.dataset.kcBand = "1";
    tips += 1;
  }
  for (const callout of panelEl.querySelectorAll(".study-callout-memory")) {
    if (callout.dataset.kcBand === "1") continue;
    callout.classList.add("kc-study-band", "kc-band-memory");
    callout.dataset.kcBand = "1";
    memory += 1;
  }

  for (const prose of panelEl.querySelectorAll(".explanation-prose")) {
    if (prose.closest("#panel-source-notes, .source-notes, .full-notes, .study-callout")) continue;
    const headings = [...prose.querySelectorAll("h2, h3")];
    for (const head of headings) {
      if (head.closest(".kc-study-band")) continue;
      const text = (head.textContent || "").replace(/\s+/g, " ").trim();
      if (!WORKED_HEADING_RE.test(text)) continue;
      const parent = head.parentNode;
      if (!parent) continue;

      const band = document.createElement("section");
      band.className = "kc-study-band kc-band-worked";
      band.dataset.kcBand = "1";
      band.setAttribute("aria-label", text);

      const headTag = head.tagName;
      const siblings = [];
      let cursor = head.nextSibling;
      while (cursor) {
        if (cursor.nodeType === 1 && isWorkedStop(cursor, headTag)) break;
        siblings.push(cursor);
        cursor = cursor.nextSibling;
      }

      head.classList.add("kc-band-head");
      parent.insertBefore(band, head);
      band.appendChild(head);
      for (const node of siblings) band.appendChild(node);
      worked += 1;
    }
  }

  return { worked, tips, memory };
}

// === TOC Slug & Diagram Anchor Helpers ======================================

export function slugifyHeading(text, seen = new Set()) {
  const base = String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "section";
  let slug = base;
  let n = 2;
  while (seen.has(slug)) {
    slug = `${base}-${n}`;
    n += 1;
  }
  seen.add(slug);
  return slug;
}

export function extractTocSlugs(headings) {
  const seen = new Set();
  const out = [];
  for (const h of headings || []) {
    const label = String(h?.label || h?.text || "").replace(/\s+/g, " ").trim();
    if (!label) continue;
    const rawId = String(h?.id || "").trim();
    const id = rawId && !seen.has(rawId) ? (seen.add(rawId), rawId) : slugifyHeading(label, seen);
    out.push({ id, label, level: Number(h?.level) === 3 ? 3 : 2 });
  }
  return out;
}

export function tagDiagramAnchors(mainEl) {
  if (!mainEl || typeof mainEl.querySelectorAll !== "function") return null;
  const figs = [...mainEl.querySelectorAll("figure.kc-diagram")].filter((el) => {
    if (el.closest("#panel-source-notes, .source-notes, .full-notes, [hidden]")) return false;
    return true;
  });
  if (!figs.length) return null;
  const first = figs[0];
  if (!first.id) first.id = "panel-diagram";
  if (!first.hasAttribute("tabindex")) first.setAttribute("tabindex", "-1");
  return { id: first.id, count: figs.length };
}

export function appendDiagramTocItem(mainEl, items, seenIds) {
  const info = tagDiagramAnchors(mainEl);
  if (!info || !seenIds || seenIds.has(info.id)) return false;
  seenIds.add(info.id);
  items.push({
    id: info.id,
    label: info.count > 1 ? `Diagrams (${info.count})` : "Diagram",
    level: 2,
  });
  return true;
}

// === Sibling Previous / Next Stepper ========================================

export function siblingPrevNext(index, id, filter = null) {
  const empty = { prev: null, next: null, position: 0, total: 0 };
  if (!index || !id || id === index.rootId) return empty;
  const node = index.byId.get(id);
  if (!node || !node.parentId || node.parentId === index.rootId) return empty;
  const rawSibs = index.children.get(node.parentId) || [];
  const siblings = filter ? rawSibs.filter((sid) => filter.has(sid)) : rawSibs;
  if (siblings.length <= 1) return empty;
  const pos = siblings.indexOf(id);
  if (pos < 0) return empty;
  return {
    prev: pos > 0 ? index.byId.get(siblings[pos - 1]) || null : null,
    next: pos < siblings.length - 1 ? index.byId.get(siblings[pos + 1]) || null : null,
    position: pos + 1,
    total: siblings.length,
  };
}

// === Diagram Lightbox Zoom Steps ============================================

export function stepLightboxZoom(current, delta) {
  const cur = Number(current);
  let idx = LIGHTBOX_ZOOMS.indexOf(cur);
  if (idx < 0) {
    idx = 0;
    for (let i = 0; i < LIGHTBOX_ZOOMS.length; i += 1) {
      if (LIGHTBOX_ZOOMS[i] <= cur) idx = i;
    }
  }
  const dir = Number(delta) > 0 ? 1 : Number(delta) < 0 ? -1 : 0;
  const nextIdx = Math.max(0, Math.min(LIGHTBOX_ZOOMS.length - 1, idx + dir));
  return LIGHTBOX_ZOOMS[nextIdx];
}

// === Relocated Topic-Panel Pure/DOM Helpers (keeps topic-panel.js <= 640) ===

function appendBacklinksTocItem(mainEl, items, seenIds) {
  const el = mainEl?.querySelector?.("#kc-backlinks");
  if (!el || el.closest("[hidden]") || seenIds.has("kc-backlinks")) return false;
  if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
  seenIds.add("kc-backlinks");
  items.push({ id: "kc-backlinks", label: "Referenced by", level: 2 });
  return true;
}

export function collectTopicHeadings(mainEl, fallbackJumpItems = [], skipSelector = "[data-toc-skip]") {
  if (!mainEl) return [];
  const items = [];
  const seenIds = new Set();
  const headings = [...mainEl.querySelectorAll("h2, h3")].filter((el) => {
    if (el.closest("[hidden]")) return false;
    if (el.closest("#panel-source-notes, .source-notes, .full-notes")) return false;
    const det = el.closest("details");
    if (det && !det.open) return false;
    if (el.matches(skipSelector) || el.closest("[data-toc-skip]")) return false;
    return el.textContent.trim().length > 0;
  });
  headings.forEach((el, idx) => {
    if (!el.id) el.id = `sec-h-${idx}`;
    if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
    if (seenIds.has(el.id)) return;
    seenIds.add(el.id);
    items.push({
      id: el.id,
      label: el.textContent.replace(/\s+/g, " ").trim(),
      level: el.tagName === "H3" ? 3 : 2,
    });
  });

  appendDiagramTocItem(mainEl, items, seenIds);

  const usableFallbacks = (fallbackJumpItems || []).filter((sec) => {
    if (!sec?.id || sec.id === "panel-key-terms" || sec.id === "panel-see-also") return false;
    const el = mainEl.querySelector(`#${CSS.escape(sec.id)}`);
    return Boolean(el && !el.closest("[hidden]"));
  });

  if (items.length >= 2) {
    for (const sec of usableFallbacks) {
      if (seenIds.has(sec.id) || sec.id === "panel-explanation") continue;
      const el = mainEl.querySelector(`#${CSS.escape(sec.id)}`);
      if (!el) continue;
      if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
      seenIds.add(sec.id);
      items.push({ id: sec.id, label: sec.label, level: 2 });
    }
    appendBacklinksTocItem(mainEl, items, seenIds);
    items.sort((a, b) => {
      const ea = document.getElementById(a.id);
      const eb = document.getElementById(b.id);
      if (!ea || !eb || ea === eb) return 0;
      return (ea.compareDocumentPosition(eb) & Node.DOCUMENT_POSITION_FOLLOWING) ? -1 : 1;
    });
    return items;
  }

  if (usableFallbacks.length >= 2) {
    const out = [...usableFallbacks];
    const fbSeen = new Set(out.map((sec) => sec.id));
    for (const sec of out) {
      const el = mainEl.querySelector(`#${CSS.escape(sec.id)}`);
      if (el && !el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
    }
    appendBacklinksTocItem(mainEl, out, fbSeen);
    return out;
  }
  return [];
}

export function renderEmptyPanelHtml(root, totalCount) {
  return `
      <div class="empty-panel">
        <p class="eyebrow">Knowledge compendium</p>
        <h1>${escapeHtml(root?.title || "Compendium")}</h1>
        <p>${escapeHtml(root?.summary || "Select a topic in the outline.")}</p>
        <p class="muted">${Number(totalCount) || 0} topics. Pick a topic from the sidebar to read its notes.</p>
        <p><button type="button" class="solid" data-act="open-glossary">A–Z glossary</button></p>
      </div>`;
}

export function renderEditPanelHtml(node) {
  return `
    <div class="panel-top">
      <div class="panel-bar"><button type="button" class="textish" data-act="cancel-edit">Cancel</button><span>Edit topic</span><button type="button" class="textish strong" data-act="save">Save</button></div>
    </div>
    <div class="panel-body">
    <label class="field">Title<input id="f-title" value="${escapeHtml(node.title)}"></label>
    <label class="field">Summary<textarea id="f-summary" rows="3">${escapeHtml(node.summary)}</textarea></label>
    <label class="field">Your notes <span class="hint-text">tidied version, shown first in Source notes</span><textarea id="f-tidy" rows="12">${escapeHtml(node.tidy || node.text || "")}</textarea></label>
    <label class="field">Original wording <span class="hint-text">kept verbatim; toggle inside Source notes</span><textarea id="f-text" rows="8">${escapeHtml(node.text)}</textarea></label>
    <label class="field">Expanded explanation <span class="hint-text">added by Grokimus; yours to edit</span><textarea id="f-expanded" rows="10">${escapeHtml(node.expanded || "")}</textarea></label>
    <label class="field">Key points <span class="hint-text">3–5 short revision bullets, one per line. Leave blank on headings and glossaries.</span><textarea id="f-keypoints" rows="5">${escapeHtml((node.keyPoints || []).join("\n"))}</textarea></label>
    <p class="hint-text">Lines that start with @@ name a source. ### is a heading, “- ” is a bullet, and “| a | b |” is a table.</p>
    <label class="field">Sources <span class="hint-text">codes, comma separated</span><input id="f-docs" value="${escapeHtml((node.docs || []).join(", "))}"></label>
    <label class="field">Tags<input id="f-tags" value="${escapeHtml((node.tags || []).join(", "))}"></label>
    <div class="row-actions"><button type="button" class="solid" data-act="save">Save on this device</button></div>
    </div>`;
}
