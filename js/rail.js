// Page guide for the reading pane. Built at render time from already-decrypted
// page data and the topic tree. Never ships new plaintext notes.

import { escapeHtml } from "./notes.js";

const RELATED_CAP = 6;

/**
 * Related pages are only the topic's own parent, children and siblings.
 * Prefer parent + children, then fill with siblings, up to `cap`.
 * No similarity, tag or keyword matching.
 */
export function relatedPages({ id, parentId, childrenOf, titleOf, cap = RELATED_CAP } = {}) {
  const out = [];
  const seen = new Set([id].filter(Boolean));
  const kidsOf = typeof childrenOf === "function" ? childrenOf : () => [];
  const title = typeof titleOf === "function" ? titleOf : () => "";

  const add = (nid, rel) => {
    if (!nid || seen.has(nid) || out.length >= cap) return;
    const name = title(nid);
    if (!name) return;
    seen.add(nid);
    out.push({ id: nid, title: name, rel });
  };

  add(parentId, "parent");
  for (const cid of kidsOf(id) || []) add(cid, "child");
  if (parentId) {
    for (const sid of kidsOf(parentId) || []) {
      if (sid === id) continue;
      add(sid, "sibling");
    }
  }
  return out;
}

function railLabel(item) {
  if (item.id === "panel-practice") return "Practice puzzle(s)";
  return item.label;
}

function tocHtml(jumpItems) {
  if (!jumpItems.length) return "";
  const links = jumpItems.map((item, i) => {
    const current = i === 0 ? ' aria-current="location" class="rail-toc-link is-current"' : ' class="rail-toc-link"';
    return `<li><button type="button"${current} data-act="jump" data-target="${escapeHtml(item.id)}">${escapeHtml(railLabel(item))}</button></li>`;
  }).join("");
  return `<nav class="page-rail-section rail-toc" aria-label="On this page">
    <h2>On this page</h2>
    <ol>${links}</ol>
  </nav>`;
}

function termsHtml(keyTerms) {
  if (!keyTerms.length) return "";
  const items = keyTerms.map((item) => {
    const term = String(item?.term || "").trim();
    if (!term) return "";
    const def = String(item?.def || "").replace(/\s+/g, " ").trim();
    const tip = escapeHtml(def ? `${term} — ${def}` : term);
    const id = String(item?.link || "").trim().replace(/^#/, "");
    if (id) {
      return `<li><button type="button" class="rail-term" data-act="open" data-id="${escapeHtml(id)}" title="${tip}">${escapeHtml(term)}</button></li>`;
    }
    return `<li><span class="rail-term" tabindex="0" title="${tip}">${escapeHtml(term)}</span></li>`;
  }).join("");
  if (!items) return "";
  return `<section class="page-rail-section rail-terms-block" aria-label="Key terms">
    <h2>Key terms</h2>
    <ul class="rail-terms">${items}</ul>
  </section>`;
}

function relLabel(rel) {
  if (rel === "parent") return "Parent";
  if (rel === "child") return "Child";
  if (rel === "sibling") return "Sibling";
  return "";
}

function relatedHtml(related) {
  if (!related.length) return "";
  const items = related.map((item) => {
    const kind = relLabel(item.rel);
    const hint = kind ? `<span class="rail-rel">${escapeHtml(kind)}</span>` : "";
    return `<li><button type="button" class="rail-related-link" data-act="open" data-id="${escapeHtml(item.id)}"><span class="rail-related-title">${escapeHtml(item.title)}</span>${hint}</button></li>`;
  }).join("");
  return `<nav class="page-rail-section rail-related" aria-label="Related pages">
    <h2>Related pages</h2>
    <ul>${items}</ul>
  </nav>`;
}

/** HTML for the sticky page guide, or an empty string when there is nothing to show. */
export function renderPageRail({ jumpItems = [], keyTerms = [], related = [] } = {}) {
  const toc = tocHtml(Array.isArray(jumpItems) ? jumpItems : []);
  const terms = termsHtml(Array.isArray(keyTerms) ? keyTerms : []);
  const rel = relatedHtml(Array.isArray(related) ? related : []);
  if (!toc && !terms && !rel) return "";
  return `<aside class="page-rail" aria-label="Page guide">${toc}${terms}${rel}</aside>`;
}
