// Topic reading panel, page rail, Recall Mode, Prev/Next pager, and scrollable table labels.

import { wrapPanelAbbrs } from "./abbr.js";
import { collectTermsForNode, keyPointsCardId, keyPointsOf, parsePracticePairs, practiceCardId, termCardId } from "./cards.js";
import { branchColor, branchInfo } from "./derived.js";
import { addSubtopic, deleteSelected, openMove, saveForm } from "./editor.js";
import { initExploded } from "./exploded.js";
import { openGlossary, openRevise } from "./glossary-view.js";
import { docLabel, idsPassingDocFilter, safeUrl } from "./model.js";
import {
  displayNotes, escapeHtml, hasOriginalToggle, initDiagramZoom, renderFullNotes, renderKeyPoints,
  renderKeyTerms, renderLead, renderStudyParts, renderYourNotes, SHOW_ORIGINAL, SHOW_TIDIED,
  SOURCE_NOTES_LABEL, splitExpanded,
} from "./notes.js";
import { draw } from "./outline-view.js";
import { isBookmarked, noteOpenedTopic, toggleBookmark, topicHasRevisionCards } from "./overview-view.js";
import { flushPersonalNote, notePipHtml, personalNoteHtml } from "./personal-notes.js";
import { initPuzzles } from "./puzzle.js";
import { applyRailToggle, RAIL_COLLAPSED_CLASS, readRailCollapsed, relatedPages, renderPageRail, writeRailCollapsed } from "./rail.js";
import {
  buildJumpItems, buildSourceNotesHtml, buildStudyFlowHtml, extractSeeAlsoIds,
  readRecallMode, recallPanelState, shouldShowSummary, writeRecallMode,
} from "./reader-content.js";
import { appendDiagramTocItem, computeTopicMeta, enhanceStudyBands, renderTopicMetaHtml, siblingPrevNext } from "./reader-enhance.js";
import { enhanceCodeBlocks, subjectPillHtml, syncTableScrollShadows } from "./reader-polish.js";
import { tierFor, tierLabel } from "./readiness.js";
import { getReviseStore } from "./revise.js";
import { subjectOfNode } from "./route.js";
import { openNode, select, subjectBySlug } from "./router.js";
import { statsForCards } from "./schedule.js";
import { runSearch, searchIsActive } from "./search-ui.js";
import { $, app, els, state, ui } from "./state.js";

const TOC_SKIP_SELECTOR = "[data-toc-skip], .backlinks-label, .subhead, .see-also-label, .section-eyebrow";

export function sectionsOf(node) {
  const ids = node?.sectionIds || [];
  return ids.map((id) => state.sections[id]).filter(Boolean);
}

export function applyAbbrs() {
  const node = state.index?.byId.get(state.selected);
  const subject = node ? subjectOfNode(state.index, state.subjects, node.id) : subjectBySlug(state.slug);
  const branch = subject?.branchId || subject?.slug || state.nodeBranch?.get(state.selected) || "";
  if (els.panel) {
    enhanceCodeBlocks(els.panel);
    initDiagramZoom(els.panel);
    initPuzzles(els.panel);
    initExploded(els.panel);
    enhanceStudyBands(els.panel);
  }
  wrapPanelAbbrs(els.panel?.querySelector(".panel-body"), branch);
}

export function fillFullNotes(node) {
  const body = $("full-notes-body");
  if (!body || body.dataset.ready === "1") return;
  body.innerHTML = renderFullNotes(sectionsOf(node), node, docLabel);
  body.dataset.ready = "1";
  applyAbbrs();
}

export function closeMoreMenu() {
  const menu = els.panel?.querySelector(".panel-more-menu");
  const btn = els.panel?.querySelector(".panel-more-btn");
  if (menu) menu.hidden = true;
  if (btn) btn.setAttribute("aria-expanded", "false");
}

export function toggleMoreMenu(btn) {
  const menu = els.panel?.querySelector(".panel-more-menu");
  if (!menu || !btn) return;
  const open = menu.hidden;
  menu.hidden = !open;
  btn.setAttribute("aria-expanded", open ? "true" : "false");
}

export function syncPanelStickyHeight() {
  const top = els.panel?.querySelector(".panel-top");
  if (!els.panel) return;
  if (!top) {
    els.panel.style.removeProperty("--panel-sticky-h");
    return;
  }
  els.panel.style.setProperty("--panel-sticky-h", `${Math.ceil(top.getBoundingClientRect().height)}px`);
}

export function topicPagerHtml(id) {
  const { prev, next, position, total } = siblingPrevNext(state.index, id, state.filter);
  if (!prev && !next) return "";
  const singleCls = prev && next ? "" : " topic-pager-single";
  const posHtml = total > 1 ? `<span class="pager-pos">${position}/${total}</span>` : "";
  const prevBtn = prev
    ? `<button type="button" class="pager-btn pager-prev" data-act="open-pager" data-id="${escapeHtml(prev.id)}"><span class="pager-dir">← Previous${next ? "" : posHtml}</span><span class="pager-title">${escapeHtml(prev.title)}</span></button>`
    : "";
  const nextBtn = next
    ? `<button type="button" class="pager-btn pager-next" data-act="open-pager" data-id="${escapeHtml(next.id)}"><span class="pager-dir">Next →${posHtml}</span><span class="pager-title">${escapeHtml(next.title)}</span></button>`
    : "";
  return `<nav class="topic-pager${singleCls}" aria-label="Previous and next topic">${prevBtn}${nextBtn}</nav>`;
}

export function jumpBarHtml(items) {
  if (!items || items.length < 2) return "";
  const buttons = items.map((item) => (
    `<button type="button" class="jump-link" data-act="jump" data-target="${escapeHtml(item.id)}">${escapeHtml(item.label)}</button>`
  )).join("");
  return `<nav class="jump-bar" aria-label="On this topic">${buttons}</nav>`;
}

function railRelatedFor(node) {
  if (!node || !state.index) return [];
  const base = relatedPages({
    id: node.id,
    parentId: node.parentId,
    childrenOf: (id) => state.index.children.get(id) || [],
    titleOf: (id) => state.index.byId.get(id)?.title,
    cap: 6,
  });
  const out = [...base];
  const seen = new Set([node.id, ...base.map((item) => item.id)]);
  for (const sid of extractSeeAlsoIds(node.expanded || "")) {
    if (out.length >= 8) break;
    if (seen.has(sid)) continue;
    const title = state.index.byId.get(sid)?.title;
    if (!title) continue;
    seen.add(sid);
    out.push({ id: sid, title, rel: "see-also" });
  }
  return out;
}

function mobileRelatedHtml(related) {
  if (!related.length) return "";
  const items = related.map((item) => (
    `<li><button type="button" class="see-also-link" data-act="open" data-id="${escapeHtml(item.id)}">${escapeHtml(item.title)}</button></li>`
  )).join("");
  return `<section id="panel-see-also" class="see-also-block mobile-related" aria-label="Related pages"><h2 class="see-also-label" data-toc-skip>Related pages</h2><ul class="see-also-list">${items}</ul></section>`;
}

export function pageRailFor(node, jumpItems, { hideTerms = false } = {}) {
  if (!node || !state.index) return "";
  const related = railRelatedFor(node);
  const keyTerms = !hideTerms && Array.isArray(node.keyTerms) ? node.keyTerms : [];
  return renderPageRail({ jumpItems, keyTerms, related, collapsed: isRailCollapsed() });
}

export function isRailCollapsed() {
  return document.documentElement.classList.contains(RAIL_COLLAPSED_CLASS);
}

export function setRailCollapsed(collapsed, { persist = true } = {}) {
  document.documentElement.classList.toggle(RAIL_COLLAPSED_CLASS, Boolean(collapsed));
  if (persist) writeRailCollapsed(localStorage, collapsed);
  const rail = els.panel?.querySelector(".page-rail");
  const button = els.panel?.querySelector(".rail-toggle");
  applyRailToggle(button, rail, collapsed);
}

export function initRailCollapsed() {
  setRailCollapsed(readRailCollapsed(localStorage), { persist: false });
}

export function initRecallMode() {
  state.recallMode = readRecallMode(localStorage);
}

export function setRailCurrentId(targetId) {
  const links = els.panel?.querySelectorAll(".page-rail [data-act='jump']");
  if (!links || !links.length) return;
  for (const link of links) {
    const on = link.dataset.target === targetId;
    link.classList.toggle("is-current", on);
    if (on) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  }
}

export function collectPageHeadings(mainEl, fallbackJumpItems = []) {
  if (!mainEl) return [];
  const items = [];
  const seenIds = new Set();
  const headings = [...mainEl.querySelectorAll("h2, h3")].filter((el) => {
    if (el.closest("[hidden]")) return false;
    if (el.closest("#panel-source-notes, .source-notes, .full-notes")) return false;
    const det = el.closest("details");
    if (det && !det.open) return false;
    if (el.matches(TOC_SKIP_SELECTOR) || el.closest("[data-toc-skip]")) return false;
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
    items.sort((a, b) => {
      const ea = document.getElementById(a.id);
      const eb = document.getElementById(b.id);
      if (!ea || !eb || ea === eb) return 0;
      return (ea.compareDocumentPosition(eb) & Node.DOCUMENT_POSITION_FOLLOWING) ? -1 : 1;
    });
    return items;
  }

  if (usableFallbacks.length >= 2) {
    for (const sec of usableFallbacks) {
      const el = mainEl.querySelector(`#${CSS.escape(sec.id)}`);
      if (el && !el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
    }
    return usableFallbacks;
  }
  return [];
}

export function disconnectRailObserver() {
  if (ui.railObserver) {
    ui.railObserver.disconnect();
    ui.railObserver = null;
  }
}

export function setupRailScrollSpy() {
  disconnectRailObserver();
  const links = [...(els.panel?.querySelectorAll(".page-rail [data-act='jump']") || [])];
  if (!links.length || !els.panel || typeof IntersectionObserver !== "function") return;
  const order = links.map((l) => l.dataset.target);
  const visible = new Set();
  ui.railObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) visible.add(entry.target.id);
      else visible.delete(entry.target.id);
    }
    const topmost = order.find((id) => visible.has(id));
    if (topmost) setRailCurrentId(topmost);
    else updateRailCurrent();
  }, {
    root: els.panel,
    rootMargin: "-88px 0px -65% 0px",
    threshold: [0, 0.1],
  });
  for (const id of order) {
    const el = document.getElementById(id);
    if (el) ui.railObserver.observe(el);
  }
}

export function rebuildPageRail(node, fallbackJumpItems, { hideTerms = false } = {}) {
  const body = els.panel?.querySelector(".panel-body");
  const mainEl = els.panel?.querySelector(".panel-main");
  if (!body || !mainEl || !node) return;
  const tocItems = collectPageHeadings(mainEl, fallbackJumpItems || []);
  for (const existing of body.querySelectorAll(".page-rail-wrap")) existing.remove();
  const html = pageRailFor(node, tocItems, { hideTerms });
  if (html) body.insertAdjacentHTML("beforeend", html);
  setupRailScrollSpy();
}

export function syncPracticeToggle(sectionEl) {
  if (!sectionEl) return;
  const items = [...sectionEl.querySelectorAll("details.practice-item")];
  const btn = sectionEl.querySelector('[data-act="practice-toggle-all"]');
  if (!btn || !items.length) return;
  const allOpen = items.every((d) => d.open);
  btn.setAttribute("aria-expanded", String(allOpen));
  btn.textContent = allOpen ? "Hide all" : "Reveal all";
}

export function updateRailCurrent() {
  const links = els.panel?.querySelectorAll(".page-rail [data-act='jump']");
  if (!links || !links.length || !els.panel) return;
  const top = els.panel.querySelector(".panel-top");
  const sticky = top ? top.getBoundingClientRect().height : 0;
  const origin = els.panel.getBoundingClientRect().top + sticky + 12;
  let current = links[0];
  for (const link of links) {
    const el = document.getElementById(link.dataset.target);
    if (el && el.getBoundingClientRect().top <= origin + 8) current = link;
  }
  setRailCurrentId(current.dataset.target);
}

export function panelStudyActions(id) {
  const bits = [];
  bits.push(
    `<button type="button" class="recall-toggle${state.recallMode ? " on" : ""}" data-act="toggle-recall" aria-pressed="${state.recallMode ? "true" : "false"}" title="Hide explanations until revealed"><span class="recall-dot" aria-hidden="true"></span>Recall mode</button>`
  );
  if (topicHasRevisionCards(id)) {
    const kids = (state.index.children.get(id) || []).length;
    const label = kids ? "Revise branch" : "Revise";
    bits.push(`<button type="button" class="panel-revise" data-act="revise-branch">${label}</button>`);
  }
  if (id !== state.index.rootId) {
    const on = isBookmarked(id);
    bits.push(`<button type="button" class="icon-btn panel-star${on ? " on" : ""}" data-act="bookmark" aria-pressed="${on ? "true" : "false"}" aria-label="${on ? "Remove bookmark" : "Bookmark topic"}">${on ? "★" : "☆"}</button>`);
  }
  bits.push(`<button type="button" class="zen-toggle${state.zenMode ? " on" : ""}" data-act="toggle-zen" aria-pressed="${state.zenMode ? "true" : "false"}" aria-keyshortcuts="z" title="Focus mode (Z)"><span class="zen-toggle-label">Focus</span><span aria-hidden="true">⛶</span></button>`);
  return `<div class="panel-tools">${bits.join("")}${moreMenuHtml(id)}</div>`;
}

export function moreMenuHtml(id) {
  const isRoot = id === state.index.rootId;
  return `<div class="panel-more">
      <button type="button" class="icon-btn panel-more-btn" data-act="toggle-more" aria-expanded="false" aria-haspopup="menu" aria-label="More actions">⋯</button>
      <div class="panel-more-menu" hidden role="menu">
        <button type="button" role="menuitem" data-act="edit">Edit</button>
        <button type="button" role="menuitem" data-act="add">Add subtopic</button>
        ${isRoot ? "" : `<button type="button" role="menuitem" data-act="move">Move</button>
        <button type="button" role="menuitem" class="danger" data-act="delete">Delete</button>`}
      </div>
    </div>`;
}

export function topicReadinessHtml(node) {
  if (!node?.id) return "";
  const cards = [];
  if (keyPointsOf(node).length) cards.push({ id: keyPointsCardId(node.id) });
  const practice = parsePracticePairs(node.expanded || "");
  for (const item of practice.items || []) cards.push({ id: practiceCardId(node.id, item.n) });
  for (const term of collectTermsForNode(node)) cards.push({ id: termCardId(node.id, term.slug) });
  if (!cards.length) return "";
  let store;
  try { store = getReviseStore(); } catch { return ""; }
  const stats = statsForCards(store || { cards: {} }, cards);
  const started = stats.reviewed > 0 && stats.readiness != null;
  const tier = tierFor(stats.readiness, started);
  const name = tierLabel(tier);
  const label = started ? `${name} ${Math.round(stats.readiness)}%` : name;
  const detail = started
    ? `${name}, ${Math.round(stats.readiness)} percent readiness for this topic`
    : "Revision not started for this topic";
  return `<span class="readiness-pill tier-${tier}" title="${escapeHtml(detail)}">${escapeHtml(label)}</span>`;
}

export function backlinksHtml(id) {
  const list = state.backlinks?.get(id) || [];
  if (!list.length) return "";
  const here = branchInfo(id).branchId;
  const chips = list.map((ref) => {
    const cross = ref.branchId && ref.branchId !== here && ref.branchTitle;
    const branch = cross ? `<span class="backlink-branch">${escapeHtml(ref.branchTitle)}</span>` : "";
    return `<button type="button" class="backlink-chip" data-act="open-ref" data-id="${escapeHtml(ref.id)}"><span class="backlink-title">${escapeHtml(ref.title)}</span>${branch}</button>`;
  }).join("");
  return `<section class="backlinks"><h2 class="backlinks-label" data-toc-skip>Referenced by (${list.length})</h2><div class="backlinks-list">${chips}</div></section>`;
}

function syncTopJumpBar(jumpItems) {
  const top = els.panel?.querySelector(".panel-top");
  if (!top) return;
  const existing = top.querySelector(".jump-bar");
  const html = jumpBarHtml(jumpItems);
  if (existing && html) existing.outerHTML = html;
  else if (existing) existing.remove();
  else if (html) top.insertAdjacentHTML("beforeend", html);
}

function renderEditPanel(node) {
  disconnectRailObserver();
  els.panel.innerHTML = `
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
  syncPanelStickyHeight();
}

export function renderPanel() {
  flushPersonalNote();
  const id = state.selected;
  if (!id || !state.index.byId.has(id)) {
    const root = state.index.byId.get(state.index.rootId);
    disconnectRailObserver();
    els.panel.innerHTML = `
      <div class="empty-panel">
        <p class="eyebrow">Knowledge compendium</p>
        <h1>${escapeHtml(root?.title || "Compendium")}</h1>
        <p>${escapeHtml(root?.summary || "Select a topic in the outline.")}</p>
        <p class="muted">${state.index.byId.size} topics. Pick a topic from the sidebar to read its notes.</p>
        <p><button type="button" class="solid" data-act="open-glossary">A–Z glossary</button></p>
      </div>`;
    syncPanelStickyHeight();
    return;
  }
  noteOpenedTopic(id);
  const node = state.index.byId.get(id);
  if (state.editing) {
    renderEditPanel(node);
    return;
  }

  const kidLinks = (state.index.children.get(id) || [])
    .map((kid) => {
      const child = state.index.byId.get(kid);
      const hidden = state.filter && !state.filter.has(kid);
      if (hidden) return "";
      return `<button type="button" class="subtopic" data-act="open" data-id="${escapeHtml(kid)}"><span class="dot" style="--c:${branchColor(kid)}"></span>${escapeHtml(child.title)}</button>`;
    })
    .join("");
  const docs = (node.docs || [])
    .map((d) => `<button type="button" class="chip" data-act="filter-doc" data-doc="${escapeHtml(d)}">${escapeHtml(docLabel(d))}</button>`)
    .join("");
  const tags = (node.tags || []).filter((t) => t !== "grokimus-added").map((t) => `<span class="chip quiet">${escapeHtml(t)}</span>`).join("");
  const url = safeUrl(node.link);
  const link = url
    ? `<p class="outlink"><a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(node.linkLabel || url)}</a></p>`
    : "";
  const hiddenNote = state.filter && !state.filter.has(id) && id !== state.index.rootId
    ? `<p class="banner">Hidden by the current source filter.</p>`
    : "";
  const orphan = !node.parentId && id !== state.index.rootId || (node.parentId && !state.index.byId.has(node.parentId));
  const orphanNote = orphan ? `<p class="banner">This topic has a missing parent and is not shown in the outline.</p>` : "";

  const ownNotes = String(node.tidy || "").trim() || String(node.text || "").trim();
  const hasExpanded = Boolean(String(node.expanded || "").trim());
  const grokBadge = (node.tags || []).includes("grokimus-added")
    ? `<span class="added-badge">Added by Grokimus</span>`
    : "";
  const leadHtml = hasExpanded ? renderLead(node) : "";
  const hasLead = Boolean(leadHtml);
  const showOwnOpen = Boolean(ownNotes) && !hasLead;
  const primaryMd = hasLead ? splitExpanded(node.expanded || "").lead : displayNotes(node, state.showOriginal);
  const showSummary = shouldShowSummary(node, primaryMd);
  const studyParts = hasExpanded
    ? renderStudyParts(node)
    : { exam: "", memory: "", practice: "", seeAlso: "", hasPractice: false };
  const keyPointsHtml = renderKeyPoints(node);
  const keyTermsHtml = renderKeyTerms(node);
  const fullSecs = sectionsOf(node);
  const canToggle = hasOriginalToggle(node);
  const wordingBtn = canToggle
    ? `<div class="source-notes-bar"><button type="button" class="wording-toggle" data-act="wording" aria-pressed="${state.showOriginal ? "true" : "false"}">${state.showOriginal ? escapeHtml(SHOW_TIDIED) : escapeHtml(SHOW_ORIGINAL)}</button></div>`
    : "";

  const openFallbackHtml = showOwnOpen
    ? `<div class="explanation-prose">${wordingBtn}<div id="your-notes-body" class="notes"></div></div>`
    : "";
  const drawerHasOwn = !showOwnOpen && Boolean(ownNotes);
  const drawerHasFull = fullSecs.length > 0;
  const sourceNotesHtml = buildSourceNotesHtml({
    label: escapeHtml(SOURCE_NOTES_LABEL),
    open: state.fullNotesOpen,
    drawerHasOwn,
    drawerHasFull,
    wordingBtn,
  });

  const related = railRelatedFor(node);
  const seeAlsoBlockHtml = studyParts.seeAlso || mobileRelatedHtml(related);
  const recall = recallPanelState({
    recallMode: state.recallMode,
    revealedForId: state.recallRevealedId,
    nodeId: id,
    hasPractice: studyParts.hasPractice,
  });

  const explanationHtml = `<div id="panel-explanation">
    ${showSummary ? `<p class="summary">${escapeHtml(node.summary)}</p>` : ""}
    ${link}
    ${docs || tags ? `<div class="chips">${docs}${tags}</div>` : ""}
    ${keyPointsHtml}
    ${hasLead ? leadHtml : openFallbackHtml}
  </div>`;
  const calloutStackHtml = (studyParts.exam || studyParts.memory || (!recall.active && studyParts.practice))
    ? `<div class="study-stack">${studyParts.exam}${studyParts.memory}${recall.active ? "" : studyParts.practice}</div>`
    : "";

  const jumpMeta = {
    showExplanation: Boolean(showSummary || hasLead || showOwnOpen),
    keyPointsHtml,
    studyParts,
    keyTermsHtml,
    hasSeeAlso: Boolean(seeAlsoBlockHtml),
  };
  ui.lastJumpMeta = jumpMeta;
  const jumpItems = buildJumpItems({ ...jumpMeta, bodyHidden: recall.bodyHidden });
  ui.lastJumpItems = jumpItems;

  const studyFlowHtml = buildStudyFlowHtml({
    recall,
    hasPractice: studyParts.hasPractice,
    practiceHtml: studyParts.practice,
    personalNote: personalNoteHtml(id),
    explanationHtml,
    calloutStackHtml,
    sourceNotesHtml,
    keyTermsHtml,
    seeAlsoBlockHtml,
  });

  const subject = subjectOfNode(state.index, state.subjects, id);
  const accent = branchColor(id);
  const childCount = (state.index.children.get(id) || []).filter((kid) => !state.filter || state.filter.has(kid)).length;
  const metaHtml = renderTopicMetaHtml(computeTopicMeta(node, { childCount }));
  els.panel.style.setProperty("--subj-accent", accent);
  els.panel.innerHTML = `
    <div class="panel-top" style="--c:${accent};--subj-accent:${accent}">
      <div class="panel-bar">
        ${subjectPillHtml(subject?.title, accent)}
        ${topicReadinessHtml(node)}
        ${panelStudyActions(id)}
      </div>
      <h1>${escapeHtml(node.title)}${notePipHtml(id)}${grokBadge}</h1>
      ${metaHtml}
      ${jumpBarHtml(jumpItems)}
    </div>
    <div class="panel-body">
    <div class="panel-main">
    ${hiddenNote}${orphanNote}
    ${studyFlowHtml}
    ${kidLinks ? `<h2 class="subhead" data-toc-skip>Subtopics</h2><div class="subtopics">${kidLinks}</div>` : ""}
    ${backlinksHtml(id)}
    ${topicPagerHtml(id)}
    </div>
    </div>`;

  const notesBody = $("your-notes-body");
  if (notesBody) notesBody.innerHTML = renderYourNotes(node, state.showOriginal);
  if (state.fullNotesOpen && fullSecs.length) fillFullNotes(node);
  applyAbbrs();
  rebuildPageRail(node, jumpItems, { hideTerms: recall.bodyHidden });
  app.syncZenMode?.();
  requestAnimationFrame(() => {
    syncPanelStickyHeight();
    updateRailCurrent();
    app.syncReadingProgress?.();
  });
}

export function onPanelClick(e) {
  const btn = e.target.closest("[data-act]");
  if (!btn || !els.panel.contains(btn)) return;
  const act = btn.dataset.act;
  if (act === "open") select(btn.dataset.id, { toggle: true });
  else if (act === "open-pager") { select(btn.dataset.id, { toggle: false, push: true }); if (els.panel) els.panel.scrollTop = 0; }
  else if (act === "open-ref") openNode(btn.dataset.id, { push: true });
  else if (act === "open-glossary") openGlossary({ push: true });
  else if (act === "bookmark") toggleBookmark(state.selected);
  else if (act === "toggle-zen") app.toggleZenMode?.();
  else if (act === "toggle-recall") {
    state.recallMode = !state.recallMode;
    state.recallRevealedId = null;
    writeRecallMode(localStorage, state.recallMode);
    renderPanel();
  } else if (act === "reveal-study") {
    const node = state.index.byId.get(state.selected);
    const body = $("panel-study-body");
    if (!node || !body) return;
    const reveal = state.recallRevealedId !== state.selected;
    state.recallRevealedId = reveal ? state.selected : null;
    body.hidden = !reveal;
    btn.setAttribute("aria-expanded", String(reveal));
    btn.classList.toggle("is-revealed", reveal);
    btn.textContent = reveal ? "Hide explanation" : "Reveal explanation";
    const jumpItems = ui.lastJumpMeta
      ? buildJumpItems({ ...ui.lastJumpMeta, bodyHidden: !reveal })
      : [];
    ui.lastJumpItems = jumpItems;
    syncTopJumpBar(jumpItems);
    if (reveal) applyAbbrs();
    rebuildPageRail(node, jumpItems, { hideTerms: !reveal });
    scheduleTableMark();
    requestAnimationFrame(() => {
      syncPanelStickyHeight();
      updateRailCurrent();
      app.syncReadingProgress?.();
    });
  } else if (act === "revise-branch") {
    const id = state.selected;
    const subject = subjectOfNode(state.index, state.subjects, id);
    if (subject) {
      openRevise({
        push: true,
        branchId: subject.rootId,
        sectionId: id === subject.rootId ? null : id,
      });
    }
  } else if (act === "toggle-more") {
    e.stopPropagation();
    toggleMoreMenu(btn);
  } else if (act === "rail-toggle") {
    setRailCollapsed(!isRailCollapsed());
    requestAnimationFrame(updateRailCurrent);
  } else if (act === "practice-toggle-all") {
    const sec = btn.closest("#panel-practice");
    if (!sec) return;
    const items = [...sec.querySelectorAll("details.practice-item")];
    const nextOpen = !items.every((d) => d.open);
    for (const d of items) d.open = nextOpen;
    syncPracticeToggle(sec);
  } else if (act === "jump") {
    const target = document.getElementById(btn.dataset.target);
    if (target && els.panel) {
      const sticky = els.panel.querySelector(".panel-top")?.getBoundingClientRect().height || 0;
      const y = target.getBoundingClientRect().top - els.panel.getBoundingClientRect().top + els.panel.scrollTop - sticky - 10;
      els.panel.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
      if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
      target.focus({ preventScroll: true });
      setRailCurrentId(btn.dataset.target);
    }
  } else if (act === "wording") {
    state.showOriginal = !state.showOriginal;
    const node = state.index.byId.get(state.selected);
    const box = $("your-notes-body");
    if (box && node) box.innerHTML = renderYourNotes(node, state.showOriginal);
    applyAbbrs();
    const hideTerms = Boolean(state.recallMode && state.recallRevealedId !== state.selected);
    rebuildPageRail(node, ui.lastJumpItems || [], { hideTerms });
    btn.setAttribute("aria-pressed", state.showOriginal ? "true" : "false");
    btn.textContent = state.showOriginal ? SHOW_TIDIED : SHOW_ORIGINAL;
  } else if (act === "edit") {
    state.editing = true;
    renderPanel();
  } else if (act === "cancel-edit") {
    state.editing = false;
    renderPanel();
  } else if (act === "save") saveForm();
  else if (act === "add") addSubtopic();
  else if (act === "move") openMove();
  else if (act === "delete") deleteSelected();
  else if (act === "filter-doc") {
    state.doc = btn.dataset.doc;
    state.filter = idsPassingDocFilter(state.index, state.doc);
    els.docFilter.value = state.doc;
    draw();
    if (searchIsActive()) runSearch({ focus: false });
  }
}

// Scrollable tables: only a table wider than its column becomes a keyboard
// tab stop, so it can be scrolled with the arrow keys.
export function tableName(wrap, n) {
  const head = [...wrap.querySelectorAll("thead th")].map((c) => c.textContent.trim()).filter(Boolean).slice(0, 3);
  return head.length ? `Table ${n}: ${head.join(", ")}` : `Table ${n}`;
}

export function markScrollableTables() {
  const counts = new Map();
  for (const wrap of document.querySelectorAll(".table-wrap, .rev-table-wrap")) {
    const scope = wrap.closest("#panel, #revise, #glossary, #inbox, #modal") || document.body;
    const n = (counts.get(scope) || 0) + 1;
    counts.set(scope, n);
    const scrolls = wrap.scrollWidth > wrap.clientWidth + 2;
    const label = tableName(wrap, n) + (scrolls ? ", scrolls sideways" : "");
    if (wrap.getAttribute("aria-label") !== label) wrap.setAttribute("aria-label", label);
    if (scrolls) {
      if (wrap.getAttribute("tabindex") !== "0") wrap.setAttribute("tabindex", "0");
    } else if (wrap.hasAttribute("tabindex")) {
      wrap.removeAttribute("tabindex");
    }
    syncTableScrollShadows(wrap);
  }
}

export function scheduleTableMark() {
  clearTimeout(ui.tableMarkTimer);
  ui.tableMarkTimer = setTimeout(markScrollableTables, 150);
}
