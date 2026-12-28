// Pure Knowledge Graph Layer helpers: reverse-link indexing, backlink chip
// rendering, internal link resolution, plain-text preview sanitization, and
// Hover-Peek viewport positioning geometry.
//
// Layering rule: imports only ./notes-markup.js and ./reader-polish.js
// (zero state.js dependency so unit tests can import directly).

import { escapeHtml } from "./notes-markup.js";
import { subjectAccentVar } from "./reader-polish.js";

export const BACKLINK_CAP = 10;

const UI_ANCHOR_SKIP = /^(?:panel-|sec-h-|kc-backlinks$|your-notes-body$|full-notes-body$|gate$|stage$|app$|outline-|search$|modal$|toast$|revise$|glossary$|inbox$)/i;
const RESERVED_ROUTE_ROOTS = new Set(["glossary", "revise", "overview", "inbox"]);

function asId(value) {
  if (typeof value === "string" || typeof value === "number") return String(value).trim();
  return "";
}

function decodeSegment(raw) {
  let s = String(raw || "");
  try { s = decodeURIComponent(s); } catch { /* keep raw */ }
  return s.replace(/[),.;:!?]+$/g, "").trim();
}

function stripNonLinkMarkup(raw) {
  return String(raw || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/~~~[\s\S]*?~~~/g, " ")
    .replace(/:::diagram\b[\s\S]*?:::/gi, " ")
    .replace(/:::puzzle\b[\s\S]*?:::/gi, " ")
    .replace(/`[^`\n]+`/g, " ");
}

function targetFromHashPath(rawPath) {
  const clean = String(rawPath || "").replace(/^#?\//, "").split(/[?#]/)[0];
  const parts = clean.split("/").filter(Boolean).map(decodeSegment).filter(Boolean);
  if (parts.length < 2) return "";
  if (RESERVED_ROUTE_ROOTS.has(parts[0].toLowerCase())) return "";
  return parts[parts.length - 1];
}

/**
 * Extract unique internal node IDs referenced via Markdown links
 * (`[Label](#id)` or `[Label](#/slug/id)`) while ignoring code fences,
 * inline code spans, `:::diagram`, and `:::puzzle` blocks.
 */
export function extractInternalLinks(markdown) {
  const cleaned = stripNonLinkMarkup(markdown);
  if (!cleaned) return [];
  const out = [];
  const seen = new Set();
  const add = (id) => {
    const norm = asId(id);
    if (!norm || seen.has(norm)) return;
    seen.add(norm);
    out.push(norm);
  };
  const re = /\]\((#[A-Za-z0-9][A-Za-z0-9_-]*|#\/[^)\s?#]+)\)/g;
  let m;
  while ((m = re.exec(cleaned))) {
    const target = m[1];
    if (target.startsWith("#/")) {
      const id = targetFromHashPath(target);
      if (id) add(id);
    } else {
      add(target.slice(1));
    }
  }
  return out;
}

function normalizeSubjectMeta(raw) {
  const obj = raw && typeof raw === "object" ? raw : {};
  const subjectId = String(obj.subjectId ?? obj.branchId ?? obj.slug ?? "").trim();
  const subjectTitle = String(obj.subjectTitle ?? obj.branchTitle ?? subjectId).trim();
  const subjectSlug = String(obj.subjectSlug ?? obj.slug ?? subjectId).trim();
  return { subjectId, subjectTitle, subjectSlug };
}

/**
 * Build an in-memory reverse-link index:
 *   targetId -> Array<{ id, title, subjectId, subjectTitle, subjectSlug, isCrossBranch }>
 * Sorted with cross-branch links first, then alphabetically by title.
 */
export function buildBacklinkIndex(nodes, resolveSubject) {
  const list = nodes ? [...nodes] : [];
  const byId = new Map();
  const metaById = new Map();
  for (const node of list) {
    const id = asId(node?.id);
    if (!id) continue;
    byId.set(id, node);
    const meta = typeof resolveSubject === "function" ? resolveSubject(node) : null;
    metaById.set(id, normalizeSubjectMeta(meta));
  }

  const index = new Map();
  const seenPairs = new Set();

  for (const [sourceId, node] of byId) {
    const srcMeta = metaById.get(sourceId);
    const text = `${node.expanded || ""}\n${node.summary || ""}`;
    const targets = extractInternalLinks(text);
    for (const targetId of targets) {
      if (!targetId || targetId === sourceId || !byId.has(targetId)) continue;
      const pairKey = `${sourceId}\0${targetId}`;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);

      const tgtMeta = metaById.get(targetId);
      const isCrossBranch = Boolean(srcMeta.subjectId && tgtMeta.subjectId && srcMeta.subjectId !== tgtMeta.subjectId);
      let bucket = index.get(targetId);
      if (!bucket) {
        bucket = [];
        index.set(targetId, bucket);
      }
      bucket.push({
        id: sourceId,
        title: String(node.title || sourceId),
        subjectId: srcMeta.subjectId,
        subjectTitle: srcMeta.subjectTitle,
        subjectSlug: srcMeta.subjectSlug,
        isCrossBranch,
      });
    }
  }

  for (const bucket of index.values()) {
    bucket.sort((a, b) => {
      if (a.isCrossBranch !== b.isCrossBranch) return a.isCrossBranch ? -1 : 1;
      const cmp = a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
      if (cmp !== 0) return cmp;
      return a.id.localeCompare(b.id);
    });
  }

  return index;
}

export function getBacklinks(index, targetId) {
  const id = asId(targetId);
  if (!id || !index || typeof index.get !== "function") return [];
  return index.get(id) || [];
}

export function backlinkHref(entry) {
  const id = asId(entry?.id);
  const slug = String(entry?.subjectSlug || entry?.subjectId || "").trim();
  if (!id) return "#/";
  return slug ? `#/${encodeURIComponent(slug)}/${encodeURIComponent(id)}` : `#${encodeURIComponent(id)}`;
}

/** Render the automatic "Referenced by" backlinks footer with hub capping. */
export function renderBacklinksSectionHtml(targetId, entries, { rootId = null, cap = BACKLINK_CAP } = {}) {
  const id = asId(targetId);
  if (!id || id === rootId || !Array.isArray(entries) || !entries.length) return "";
  const limit = Math.max(1, Number(cap) || BACKLINK_CAP);
  const crossCount = entries.reduce((sum, e) => sum + (e?.isCrossBranch ? 1 : 0), 0);
  const hasOverflow = entries.length > limit;

  const chips = entries.map((ref, idx) => {
    const color = subjectAccentVar(ref.subjectSlug || ref.subjectId);
    const overflow = hasOverflow && idx >= limit;
    const cls = [
      "kc-backlink-chip",
      "backlink-chip",
      ref.isCrossBranch ? "is-cross-branch" : "",
      overflow ? "is-overflow" : "",
    ].filter(Boolean).join(" ");
    const branch = ref.isCrossBranch && ref.subjectTitle
      ? `<span class="backlink-branch">${escapeHtml(ref.subjectTitle)}</span>`
      : "";
    return `<a class="${cls}" href="${escapeHtml(backlinkHref(ref))}" data-node-id="${escapeHtml(ref.id)}"${overflow ? " hidden" : ""}><span class="kc-backlink-dot" style="--c:${escapeHtml(color)}" aria-hidden="true"></span><span class="backlink-title">${escapeHtml(ref.title)}</span>${branch}</a>`;
  }).join("");

  const crossBadge = crossCount > 0
    ? `<span class="kc-backlinks-cross">${crossCount} cross-branch</span>`
    : "";
  const moreBtn = hasOverflow
    ? `<div class="kc-backlinks-more"><button type="button" class="kc-backlinks-toggle" data-act="toggle-backlinks" aria-expanded="false" data-total="${entries.length}" data-cap="${limit}">Show all ${entries.length}</button></div>`
    : "";

  return `<section id="kc-backlinks" class="kc-backlinks backlinks" aria-labelledby="kc-backlinks-heading" tabindex="-1"><div class="kc-backlinks-head"><h2 id="kc-backlinks-heading" class="kc-backlinks-title backlinks-label" data-toc-skip>Referenced by</h2><span class="kc-backlinks-count">${entries.length}</span>${crossBadge}</div><div class="kc-backlinks-list backlinks-list">${chips}</div>${moreBtn}</section>`;
}

/** Resolve an internal topic node ID from a link href; return "" for external/UI links. */
export function resolveLinkTargetId(href, currentOrigin = "") {
  const raw = String(href || "").trim();
  if (!raw) return "";
  if (/^(?:mailto|tel|javascript|data|blob):/i.test(raw)) return "";

  let hash = "";
  if (raw.startsWith("#")) {
    hash = raw;
  } else {
    try {
      const base = currentOrigin || "https://example.invalid";
      const parsed = new URL(raw, base);
      if (!currentOrigin) return "";
      if (parsed.origin !== currentOrigin) return "";
      hash = parsed.hash || "";
    } catch {
      return "";
    }
  }

  if (!hash || hash === "#" || hash === "#/") return "";
  if (hash.startsWith("#/")) {
    const id = targetFromHashPath(hash);
    if (!id || UI_ANCHOR_SKIP.test(id)) return "";
    return id;
  }
  const simple = decodeSegment(hash.slice(1));
  if (!simple || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(simple)) return "";
  if (UI_ANCHOR_SKIP.test(simple)) return "";
  return simple;
}

/** Strip Markdown formatting into plain readable text for Hover-Peek summaries. */
export function plainPreviewText(raw) {
  return String(raw || "")
    .replace(/:::diagram\b[\s\S]*?:::/gi, " ")
    .replace(/:::puzzle\b[\s\S]*?:::/gi, " ")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[`*_~]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Build escaped HTML for the Hover-Peek preview card. */
export function renderLinkPeekHtml(meta) {
  if (!meta) return "";
  const color = subjectAccentVar(meta.subjectSlug || meta.subjectId);
  const subj = String(meta.subjectTitle || meta.subjectId || "Topic").trim();
  const cross = meta.isCrossBranch
    ? `<span class="kc-peek-cross">Cross-branch</span>`
    : "";
  const summary = plainPreviewText(meta.summary);
  const summaryHtml = summary
    ? `<p class="kc-peek-summary">${escapeHtml(summary)}</p>`
    : "";

  const stats = [];
  if (Number(meta.readMinutes) > 0) stats.push(`~${meta.readMinutes} min`);
  if (Number(meta.diagramCount) > 0) {
    stats.push(`${meta.diagramCount} ${meta.diagramCount === 1 ? "diagram" : "diagrams"}`);
  }
  if (Number(meta.puzzleCount) > 0) {
    stats.push(`${meta.puzzleCount} ${meta.puzzleCount === 1 ? "lab" : "labs"}`);
  }
  if (Number(meta.backlinkCount) > 0) {
    stats.push(`${meta.backlinkCount} ${meta.backlinkCount === 1 ? "ref" : "refs"}`);
  }
  const statsHtml = stats.length
    ? `<span class="kc-peek-stats">${escapeHtml(stats.join(" · "))}</span>`
    : `<span class="kc-peek-stats"></span>`;

  return `<div class="kc-peek-eyebrow"><span class="kc-peek-dot" style="--c:${escapeHtml(color)}" aria-hidden="true"></span><span class="kc-peek-subject">${escapeHtml(subj)}</span>${cross}</div><div class="kc-peek-title">${escapeHtml(meta.title || "")}</div>${summaryHtml}<div class="kc-peek-foot">${statsHtml}<span class="kc-peek-cue">Click to open</span></div>`;
}

/** Compute viewport-clamped position above or below an anchor rect. */
export function computePeekPosition(anchorRect, cardSize, viewport, { margin = 12, gap = 10 } = {}) {
  const vw = Math.max(0, Number(viewport?.width) || 0);
  const vh = Math.max(0, Number(viewport?.height) || 0);
  const cw = Math.max(0, Number(cardSize?.width) || 320);
  const ch = Math.max(0, Number(cardSize?.height) || 140);
  const aLeft = Number(anchorRect?.left) || 0;
  const aTop = Number(anchorRect?.top) || 0;
  const aBottom = Number(anchorRect?.bottom) || aTop;
  const aWidth = Math.max(0, Number(anchorRect?.width) || 0);

  let left = aLeft + aWidth / 2 - cw / 2;
  const maxLeft = Math.max(margin, vw - cw - margin);
  left = Math.max(margin, Math.min(left, maxLeft));

  const belowTop = aBottom + gap;
  const aboveTop = aTop - gap - ch;
  let placement = "bottom";
  let top = belowTop;
  if (belowTop + ch > vh - margin && aboveTop >= margin) {
    placement = "top";
    top = aboveTop;
  }
  const maxTop = Math.max(margin, vh - ch - margin);
  top = Math.max(margin, Math.min(top, maxTop));

  return { left: Math.round(left), top: Math.round(top), placement };
}
