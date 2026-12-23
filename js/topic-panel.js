// Topic reading panel, page rail, Prev/Next pager, and scrollable table labels.

import { wrapPanelAbbrs } from "./abbr.js";
import {
  collectTermsForNode,
  keyPointsCardId,
  keyPointsOf,
  parsePracticePairs,
  practiceCardId,
  termCardId,
} from "./cards.js";
import { branchColor, branchInfo } from "./derived.js";
import { addSubtopic, deleteSelected, openMove, saveForm } from "./editor.js";
import { initExploded } from "./exploded.js";
import { openGlossary, openRevise } from "./glossary-view.js";
import { ancestorIds, docLabel, idsPassingDocFilter, safeUrl } from "./model.js";
import {
  escapeHtml,
  FULL_NOTES_LABEL,
  hasOriginalToggle,
  initDiagramZoom,
  renderDepth,
  renderFullNotes,
  renderKeyPoints,
  renderKeyTerms,
  renderLead,
  renderStudyLayers,
  renderYourNotes,
  SHOW_ORIGINAL,
  SHOW_TIDIED,
  YOUR_NOTES_LABEL,
} from "./notes.js";
import { draw, prevNextTopics } from "./outline-view.js";
import { isBookmarked, noteOpenedTopic, toggleBookmark, topicHasRevisionCards } from "./overview-view.js";
import { flushPersonalNote, notePipHtml, personalNoteHtml } from "./personal-notes.js";
import { initPuzzles } from "./puzzle.js";
import {
  applyRailToggle,
  RAIL_COLLAPSED_CLASS,
  readRailCollapsed,
  relatedPages,
  renderPageRail,
  writeRailCollapsed,
} from "./rail.js";
import { tierFor, tierLabel } from "./readiness.js";
import { getReviseStore } from "./revise.js";
import { subjectOfNode } from "./route.js";
import { openNode, select, subjectBySlug } from "./router.js";
import { statsForCards } from "./schedule.js";
import { runSearch, searchIsActive } from "./search-ui.js";
import { $, els, state, ui } from "./state.js";

export function sectionsOf(node) {
  const ids = node?.sectionIds || [];
  return ids.map((id) => state.sections[id]).filter(Boolean);
}

export function applyAbbrs() {
  const node = state.index?.byId.get(state.selected);
  const subject = node ? subjectOfNode(state.index, state.subjects, node.id) : subjectBySlug(state.slug);
  const branch = subject?.branchId || subject?.slug || state.nodeBranch?.get(state.selected) || "";
  if (els.panel) initDiagramZoom(els.panel);
  if (els.panel) initPuzzles(els.panel);
  if (els.panel) initExploded(els.panel);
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
  const { prev, next } = prevNextTopics(id);
  if (!prev && !next) return "";
  const prevBtn = prev
    ? `<button type="button" class="pager-btn pager-prev" data-act="open-pager" data-id="${escapeHtml(prev.id)}"><span class="pager-dir">← Previous</span><span class="pager-title">${escapeHtml(prev.title)}</span></button>`
    : `<span class="pager-spacer" aria-hidden="true"></span>`;
  const nextBtn = next
    ? `<button type="button" class="pager-btn pager-next" data-act="open-pager" data-id="${escapeHtml(next.id)}"><span class="pager-dir">Next →</span><span class="pager-title">${escapeHtml(next.title)}</span></button>`
    : `<span class="pager-spacer" aria-hidden="true"></span>`;
  return `<nav class="topic-pager" aria-label="Previous and next topic">${prevBtn}${nextBtn}</nav>`;
}

export function jumpBarHtml(items) {
  if (!items.length) return "";
  const buttons = items.map((item) => (
    `<button type="button" class="jump-link" data-act="jump" data-target="${item.id}">${item.label}</button>`
  )).join("");
  return `<nav class="jump-bar" aria-label="On this topic">${buttons}</nav>`;
}

export function pageRailFor(node, jumpItems) {
  if (!node || !state.index) return "";
  const related = relatedPages({
    id: node.id,
    parentId: node.parentId,
    childrenOf: (id) => state.index.children.get(id) || [],
    titleOf: (id) => state.index.byId.get(id)?.title,
    cap: 6,
  });
  const keyTerms = Array.isArray(node.keyTerms) ? node.keyTerms : [];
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
    const det = el.closest("details");
    if (det && !det.open) return false;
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

  if (items.length >= 2) {
    // Append major study sections when they aren't already listed as h2/h3 headings.
    for (const sec of fallbackJumpItems) {
      if (!sec?.id || seenIds.has(sec.id) || sec.id === "panel-explanation") continue;
      const el = mainEl.querySelector(`#${CSS.escape(sec.id)}`);
      if (!el) continue;
      if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
      seenIds.add(sec.id);
      items.push({ id: sec.id, label: sec.label, level: 2 });
    }
    // Sort in true DOM order.
    items.sort((a, b) => {
      const ea = document.getElementById(a.id);
      const eb = document.getElementById(b.id);
      if (!ea || !eb || ea === eb) return 0;
      return (ea.compareDocumentPosition(eb) & Node.DOCUMENT_POSITION_FOLLOWING) ? -1 : 1;
    });
    return items;
  }

  if (fallbackJumpItems.length >= 2) {
    for (const sec of fallbackJumpItems) {
      const el = document.getElementById(sec.id);
      if (el && !el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
    }
    return fallbackJumpItems;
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

export function rebuildPageRail(node, fallbackJumpItems) {
  const body = els.panel?.querySelector(".panel-body");
  const mainEl = els.panel?.querySelector(".panel-main");
  if (!body || !mainEl || !node) return;
  const tocItems = collectPageHeadings(mainEl, fallbackJumpItems || []);
  const existing = body.querySelector(".page-rail-wrap");
  if (existing) existing.remove();
  const html = pageRailFor(node, tocItems);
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
  if (topicHasRevisionCards(id)) {
    const kids = (state.index.children.get(id) || []).length;
    const label = kids ? "Revise branch" : "Revise";
    bits.push(`<button type="button" class="panel-revise" data-act="revise-branch">${label}</button>`);
  }
  if (id !== state.index.rootId) {
    const on = isBookmarked(id);
    bits.push(`<button type="button" class="icon-btn panel-star${on ? " on" : ""}" data-act="bookmark" aria-pressed="${on ? "true" : "false"}" aria-label="${on ? "Remove bookmark" : "Bookmark topic"}">${on ? "★" : "☆"}</button>`);
  }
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
  return `<section class="backlinks"><h2 class="backlinks-label">Referenced by (${list.length})</h2><div class="backlinks-list">${chips}</div></section>`;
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
  const crumbs = [...ancestorIds(state.index, id)].reverse();
  const crumbHtml = crumbs
    .map((cid) => `<button type="button" data-act="open" data-id="${escapeHtml(cid)}">${escapeHtml(state.index.byId.get(cid).title)}</button>`)
    .join(`<span class="sep">/</span>`);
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

  if (state.editing) {
    disconnectRailObserver();
    els.panel.innerHTML = `
      <div class="panel-top">
        <div class="panel-bar"><button type="button" class="textish" data-act="cancel-edit">Cancel</button><span>Edit topic</span><button type="button" class="textish strong" data-act="save">Save</button></div>
      </div>
      <div class="panel-body">
      <label class="field">Title<input id="f-title" value="${escapeHtml(node.title)}"></label>
      <label class="field">Summary<textarea id="f-summary" rows="3">${escapeHtml(node.summary)}</textarea></label>
      <label class="field">Your notes <span class="hint-text">tidied version, shown first on the topic</span><textarea id="f-tidy" rows="12">${escapeHtml(node.tidy || node.text || "")}</textarea></label>
      <label class="field">Original wording <span class="hint-text">kept verbatim; one tap away on the topic page</span><textarea id="f-text" rows="8">${escapeHtml(node.text)}</textarea></label>
      <label class="field">Expanded explanation <span class="hint-text">added by Grokimus; yours to edit</span><textarea id="f-expanded" rows="10">${escapeHtml(node.expanded || "")}</textarea></label>
      <label class="field">Key points <span class="hint-text">3–5 short revision bullets, one per line. Leave blank on headings and glossaries.</span><textarea id="f-keypoints" rows="5">${escapeHtml((node.keyPoints || []).join("\n"))}</textarea></label>
      <p class="hint-text">Lines that start with @@ name a source. ### is a heading, “- ” is a bullet, and “| a | b |” is a table.</p>
      <label class="field">Sources <span class="hint-text">codes, comma separated</span><input id="f-docs" value="${escapeHtml((node.docs || []).join(", "))}"></label>
      <label class="field">Tags<input id="f-tags" value="${escapeHtml((node.tags || []).join(", "))}"></label>
      <div class="row-actions"><button type="button" class="solid" data-act="save">Save on this device</button></div>
      </div>`;
    syncPanelStickyHeight();
    return;
  }

  const ownNotes = String(node.tidy || "").trim() || String(node.text || "").trim();
  const hasExpanded = Boolean(String(node.expanded || "").trim());
  const grokimusAdded = (node.tags || []).includes("grokimus-added");
  const grokBadge = grokimusAdded
    ? `<span class="added-badge">Added by Grokimus</span>`
    : "";
  const canToggle = hasOriginalToggle(node);
  const yourNotes = ownNotes
    ? `<section class="your-notes">
         <div class="your-notes-bar">
           <div class="your-notes-label">${escapeHtml(YOUR_NOTES_LABEL)}</div>
           ${canToggle ? `<button type="button" class="wording-toggle" data-act="wording" aria-pressed="${state.showOriginal ? "true" : "false"}">${state.showOriginal ? escapeHtml(SHOW_TIDIED) : escapeHtml(SHOW_ORIGINAL)}</button>` : ""}
         </div>
         <div id="your-notes-body" class="notes"></div>
       </section>`
    : "";
  // Teaching lead (before Exam tips). If there is no owner text, show it in the open.
  // Exam tips, Memory aids and Practice are always visible, never behind More depth.
  const leadHtml = hasExpanded ? renderLead(node) : "";
  const hasLead = Boolean(leadHtml);
  const expandInOpen = hasLead && !ownNotes;
  const more = hasLead
    ? (expandInOpen
      ? `<div id="depth-body" class="notes grokimus-open"></div>`
      : `<button type="button" class="depth-btn" data-act="depth" aria-expanded="${state.depthOpen ? "true" : "false"}">${state.depthOpen ? "Hide depth" : "More depth"}</button>
       <div id="depth-body" class="notes" ${state.depthOpen ? "" : "hidden"}></div>`)
    : "";
  const studyLayers = renderStudyLayers(node);
  const fullSecs = sectionsOf(node);
  const fullNotes = fullSecs.length
    ? `<details class="full-notes" ${state.fullNotesOpen ? "open" : ""}>
         <summary>${escapeHtml(FULL_NOTES_LABEL)}</summary>
         <div id="full-notes-body" class="full-notes-body notes"></div>
       </details>`
    : "";

  const keyTermsHtml = renderKeyTerms(node);
  const keyPointsHtml = renderKeyPoints(node);
  const jumpItems = [];
  if (node.summary || ownNotes || hasLead) jumpItems.push({ id: "panel-explanation", label: "Explanation" });
  if (keyPointsHtml) jumpItems.push({ id: "panel-key-points", label: "Key points" });
  if (studyLayers.includes("id=\"panel-exam-tips\"")) jumpItems.push({ id: "panel-exam-tips", label: "Exam tips" });
  if (studyLayers.includes("id=\"panel-memory-aids\"")) jumpItems.push({ id: "panel-memory-aids", label: "Memory aids" });
  if (studyLayers.includes("id=\"panel-practice\"")) jumpItems.push({ id: "panel-practice", label: "Practice" });
  if (keyTermsHtml) jumpItems.push({ id: "panel-key-terms", label: "Key terms" });
  ui.lastJumpItems = jumpItems;

  els.panel.innerHTML = `
    <div class="panel-top" style="--c:${branchColor(id)}">
      <div class="panel-bar">
        <div class="crumbs">${crumbHtml}</div>
        ${topicReadinessHtml(node)}
        ${panelStudyActions(id)}
      </div>
      <h1>${escapeHtml(node.title)}${notePipHtml(id)}${grokBadge}</h1>
      ${jumpBarHtml(jumpItems)}
    </div>
    <div class="panel-body">
    <div class="panel-main">
    ${hiddenNote}${orphanNote}
    <div id="panel-explanation">
    ${node.summary ? `<p class="summary">${escapeHtml(node.summary)}</p>` : ""}
    ${link}
    ${docs || tags ? `<div class="chips">${docs}${tags}</div>` : ""}
    ${yourNotes}
    ${expandInOpen ? more : ""}
    ${keyPointsHtml}
    ${!expandInOpen ? more : ""}
    </div>
    ${studyLayers}
    ${keyTermsHtml}
    ${fullNotes}
    ${kidLinks ? `<h2 class="subhead">Subtopics</h2><div class="subtopics">${kidLinks}</div>` : ""}
    ${personalNoteHtml(id)}
    ${backlinksHtml(id)}
    ${topicPagerHtml(id)}
    </div>
    </div>`;

  const notesBody = $("your-notes-body");
  if (notesBody) notesBody.innerHTML = renderYourNotes(node, state.showOriginal);
  if ((expandInOpen || state.depthOpen) && hasLead) {
    const box = $("depth-body");
    if (box) box.innerHTML = renderDepth(node);
  }
  if (state.fullNotesOpen && fullSecs.length) fillFullNotes(node);
  applyAbbrs();
  rebuildPageRail(node, jumpItems);
  requestAnimationFrame(() => {
    syncPanelStickyHeight();
    updateRailCurrent();
  });
}

export function onPanelClick(e) {
  const btn = e.target.closest("[data-act]");
  if (!btn || !els.panel.contains(btn)) return;
  const act = btn.dataset.act;
  if (act === "open") select(btn.dataset.id, { toggle: true });
  else if (act === "open-pager") select(btn.dataset.id, { toggle: false, push: true });
  else if (act === "open-ref") openNode(btn.dataset.id, { push: true });
  else if (act === "open-glossary") openGlossary({ push: true });
  else if (act === "bookmark") toggleBookmark(state.selected);
  else if (act === "revise-branch") {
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
    rebuildPageRail(node, ui.lastJumpItems || []);
    btn.setAttribute("aria-pressed", state.showOriginal ? "true" : "false");
    btn.textContent = state.showOriginal ? SHOW_TIDIED : SHOW_ORIGINAL;
  } else if (act === "depth") {
    state.depthOpen = !state.depthOpen;
    const box = $("depth-body");
    const node = state.index.byId.get(state.selected);
    if (state.depthOpen && box && node && !box.dataset.ready) {
      box.innerHTML = renderDepth(node);
      box.dataset.ready = "1";
      applyAbbrs();
    }
    if (box) box.hidden = !state.depthOpen;
    rebuildPageRail(node, ui.lastJumpItems || []);
    btn.setAttribute("aria-expanded", state.depthOpen ? "true" : "false");
    btn.textContent = state.depthOpen ? "Hide depth" : "More depth";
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
  }
}

export function scheduleTableMark() {
  clearTimeout(ui.tableMarkTimer);
  ui.tableMarkTimer = setTimeout(markScrollableTables, 150);
}
