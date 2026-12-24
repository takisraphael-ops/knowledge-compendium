// Sole subject outline view, desktop collapsible sidebar, mobile slide-over drawer,
// and outline-order previous/next topic resolution.

import { branchColor } from "./derived.js";
import { ancestorIds, outlineOrder, prevNextInOrder, subtreeIds } from "./model.js";
import { escapeHtml, highlightTitle } from "./notes.js";
import { renderOverview } from "./overview-view.js";
import { loadNotes } from "./progress.js";
import { currentExamVersion, getReviseStore } from "./revise.js";
import { subjectOfNode } from "./route.js";
import { app, els, PHONE_READER, SIDEBAR_KEY, state, store, ui } from "./state.js";
import { filterOutlineIds, lensNodeSet, nodeMasteryMap } from "./study-metrics.js";
import { cssEscape } from "./ui-kit.js";

let drawerMediaWired = false;

export function layoutRoot() {
  return state.mode === "subject" && state.focusId ? state.focusId : state.index?.rootId;
}

export function notedIdSet() {
  const out = new Set();
  let notes = {};
  try { notes = loadNotes(store) || {}; } catch { notes = {}; }
  for (const [id, rec] of Object.entries(notes)) {
    if (String(rec?.text || "").trim()) out.add(id);
  }
  if (ui.noteDraft?.id) {
    if (String(ui.noteDraft.text || "").trim()) out.add(ui.noteDraft.id);
    else out.delete(ui.noteDraft.id);
  }
  return out;
}

function activeLensFilterInfo() {
  if (state.lensPack) {
    const info = lensNodeSet(state.lensPack, state.activeLensId, currentExamVersion());
    if (info.lens && info.nodeIds.size) return info;
  }
  if (state.activeLensNodeIds?.size) {
    const fallbackCode = state.activeLensId === "cs0-003" ? "CS0-003" : state.activeLensId === "sy0-701" ? "SY0-701" : "SY0-801";
    return { lens: null, code: fallbackCode, nodeIds: state.activeLensNodeIds };
  }
  return { lens: null, code: "SY0-801", nodeIds: state.sy0801NodeIds || new Set() };
}

export function subjectHasSy0801(rootId) {
  if (!state.index || !rootId) return false;
  const { nodeIds } = activeLensFilterInfo();
  if (!nodeIds?.size) return false;
  for (const id of subtreeIds(state.index, rootId)) {
    if (nodeIds.has(id)) return true;
  }
  return false;
}

export function effectiveOutlineFilter() {
  const root = layoutRoot();
  if (state.mode !== "subject" || !root || !state.index) {
    return { keep: state.filter, matchedCount: null, active: "all", notedSet: new Set(), lensCode: "SY0-801" };
  }
  const activeLens = activeLensFilterInfo();
  const hasLens = subjectHasSy0801(root);
  let active = state.outlineFilter || "all";
  if ((active === "lens" || active === "sy0-801") && !hasLens) {
    active = "all";
    state.outlineFilter = "all";
  }
  const notedSet = notedIdSet();
  if (active === "all") {
    return { keep: state.filter, matchedCount: null, active, notedSet, lensCode: activeLens.code };
  }
  const rawMatch = (active === "lens" || active === "sy0-801") ? activeLens.nodeIds : notedSet;
  const scoped = new Set();
  for (const id of rawMatch) {
    if (!state.filter || state.filter.has(id)) scoped.add(id);
  }
  const { keep, matchedCount } = filterOutlineIds(state.index, root, scoped);
  return { keep, matchedCount, active, notedSet, lensCode: activeLens.code };
}

export function passes(id) {
  return !state.filter || state.filter.has(id);
}

export function visibleKids(id, keep = null) {
  const filter = keep || (state.mode === "subject" ? effectiveOutlineFilter().keep : state.filter);
  return (state.index?.children.get(id) || []).filter((kid) => !filter || filter.has(kid));
}

export function prevNextTopics(id) {
  const root = layoutRoot();
  if (!state.index || !root || !id) return { prev: null, next: null };
  const order = outlineOrder(state.index, root, state.filter);
  const { prevId, nextId } = prevNextInOrder(order, id);
  return {
    prev: prevId ? state.index.byId.get(prevId) || null : null,
    next: nextId ? state.index.byId.get(nextId) || null : null,
  };
}

export function isMobileViewport() {
  return typeof window !== "undefined" && Boolean(window.matchMedia?.(PHONE_READER).matches);
}

export function syncOutlineDrawerA11y() {
  const view = els.outlineView;
  const toggle = els.outlineToggle;
  const backdrop = els.outlineBackdrop;
  const panel = els.panel;
  const subject = state.mode === "subject";
  const mobile = isMobileViewport();

  if (!mobile || !subject) state.drawerOpen = false;
  const drawerActive = subject && mobile && state.drawerOpen;
  const collapsed = subject && !mobile && state.sidebarCollapsed;

  document.body.classList.toggle("drawer-open", drawerActive);
  document.body.classList.toggle("sidebar-collapsed", collapsed);

  if (view) {
    if (mobile && subject) view.setAttribute("role", "dialog");
    else view.removeAttribute("role");
    if (drawerActive) view.setAttribute("aria-modal", "true");
    else view.removeAttribute("aria-modal");
  }
  if (backdrop) backdrop.hidden = !drawerActive;
  if (panel) panel.inert = drawerActive;
  const header = document.querySelector("#app > header");
  if (header) header.inert = drawerActive;
  if (toggle) {
    const expanded = mobile ? drawerActive : !collapsed;
    toggle.setAttribute("aria-expanded", String(expanded));
    toggle.setAttribute("aria-label", mobile
      ? (drawerActive ? "Close outline" : "Open outline")
      : (collapsed ? "Show outline" : "Hide outline"));
  }
}

export function openOutlineDrawer() {
  if (state.mode !== "subject" || !isMobileViewport()) return;
  state.drawerOpen = true;
  syncOutlineDrawerA11y();
  const focusTarget = els.outlineTree?.querySelector(".ol-row.selected [data-ol-select]")
    || els.outlineView?.querySelector("#outline-close")
    || els.outlineTree?.querySelector("[data-ol-select]");
  focusTarget?.focus({ preventScroll: true });
}

export function closeOutlineDrawer({ restoreFocus = true } = {}) {
  if (!state.drawerOpen) return;
  state.drawerOpen = false;
  syncOutlineDrawerA11y();
  if (restoreFocus) els.outlineToggle?.focus({ preventScroll: true });
}

export function toggleOutlineSidebar() {
  if (state.mode !== "subject") return;
  if (isMobileViewport()) {
    if (state.drawerOpen) closeOutlineDrawer({ restoreFocus: true });
    else openOutlineDrawer();
    return;
  }
  state.sidebarCollapsed = !state.sidebarCollapsed;
  try { localStorage.setItem(SIDEBAR_KEY, state.sidebarCollapsed ? "1" : "0"); } catch { /* ignore */ }
  syncOutlineDrawerA11y();
}

export function wireOutlineDrawer() {
  if (drawerMediaWired || typeof window === "undefined" || !window.matchMedia) return;
  drawerMediaWired = true;
  const mq = window.matchMedia(PHONE_READER);
  const onChange = () => syncOutlineDrawerA11y();
  if (typeof mq.addEventListener === "function") mq.addEventListener("change", onChange);
  else if (typeof mq.addListener === "function") mq.addListener(onChange);
}

export function syncSurface() {
  const overview = state.mode === "overview";
  const subject = state.mode === "subject";
  document.body.classList.toggle("overview-mode", overview);
  document.body.classList.toggle("outline-mode", subject);
  document.body.classList.toggle("panel-open", subject && Boolean(state.selected));
  if (els.overviewGrid) els.overviewGrid.hidden = !overview;
  if (els.outlineView) els.outlineView.hidden = !subject;
  if (els.panel) els.panel.hidden = !subject;
  if (els.outlineToggle) els.outlineToggle.hidden = !subject;
  if (!subject) state.drawerOpen = false;
  syncOutlineDrawerA11y();
  if (overview) renderOverview();
  if (subject) renderOutline();
  else if (els.outlineTree) els.outlineTree.dataset.key = "";
  flushOutlineScroll();
  app.syncReadingProgress?.();
}

export function draw() {
  if (!state.index) return;
  syncSurface();
  app.renderNav?.();
  app.syncSourceFilterNotice?.();
}

function statusDotHtml(status) {
  if (status === "mature") {
    return `<span class="ol-status st-mature" title="Mastered" aria-hidden="true"></span>`;
  }
  if (status === "learning" || status === "due" || status === "lapsed") {
    const label = status === "due" ? "Due for review" : status === "lapsed" ? "Needs review" : "Learning";
    return `<span class="ol-status st-${status}" title="${label}" aria-hidden="true"></span>`;
  }
  return `<span class="ol-status st-unseen" aria-hidden="true"></span>`;
}

export function outlineRow(id, depth, seen = new Set(), ctx = null) {
  if (!id || seen.has(id) || depth > 80) return "";
  seen.add(id);
  const node = state.index.byId.get(id);
  if (!node) return "";
  const kids = visibleKids(id, ctx?.keep || null);
  const isRoot = id === layoutRoot();
  const open = isRoot || Boolean(ctx?.forceExpand) || state.expanded.has(id);
  const color = branchColor(id);
  const isSelected = id === state.selected;
  const selected = isSelected ? " selected" : "";
  const current = isSelected ? ' aria-current="page"' : "";
  const chevron = !isRoot && kids.length
    ? `<button type="button" class="ol-chevron" data-ol-toggle="${escapeHtml(id)}" aria-expanded="${open ? "true" : "false"}" aria-label="${open ? "Collapse" : "Expand"}"><span class="chev" aria-hidden="true"></span></button>`
    : `<span class="ol-chevron-spacer" aria-hidden="true"></span>`;
  const badge = !open && kids.length ? `<span class="ol-badge">${kids.length}</span>` : "";
  const status = ctx?.masteryMap?.get(id) || "unseen";
  const noteInd = ctx?.notedSet?.has(id)
    ? `<span class="ol-note-ind" title="Personal note saved" aria-label="Has personal note"></span>`
    : "";
  const activeBranch = ctx?.activeAncestors?.has(id) ? " is-branch-active" : "";
  const row = `<div class="ol-row${selected}" role="treeitem" data-ol-id="${escapeHtml(id)}" aria-selected="${isSelected ? "true" : "false"}" aria-expanded="${kids.length ? String(open) : "false"}" style="--depth:${depth};--c:${color}"><span class="ol-accent" aria-hidden="true"></span>${chevron}<button type="button" class="ol-label" data-ol-select="${escapeHtml(id)}"${current}>${statusDotHtml(status)}<span class="ol-title" title="${escapeHtml(node.title)}">${highlightTitle(node.title, state.query)}</span>${noteInd}${badge}</button></div>`;
  const children = open && kids.length
    ? `<div class="ol-children${activeBranch}" role="group" style="--guide-depth:${depth}">${kids.map((kid) => outlineRow(kid, depth + 1, seen, ctx)).join("")}</div>`
    : "";
  return row + children;
}

export function renderOutlineFilters(root, active, notedSet, lensCode = "SY0-801") {
  const bar = els.outlineFilters;
  if (!bar || !root || !state.index) return;
  const hasLens = subjectHasSy0801(root);
  let notedInSubject = 0;
  for (const id of subtreeIds(state.index, root)) {
    if (id !== root && notedSet.has(id)) notedInSubject += 1;
  }
  const pills = [{ id: "all", label: "All" }];
  if (hasLens) pills.push({ id: "lens", label: lensCode });
  pills.push({ id: "noted", label: notedInSubject ? `Noted (${notedInSubject})` : "Noted" });
  const html = pills.map((p) => {
    const on = active === p.id || (p.id === "lens" && active === "sy0-801");
    return `<button type="button" class="ol-filter-pill${on ? " on" : ""}" data-ol-filter="${p.id}" aria-pressed="${on ? "true" : "false"}">${escapeHtml(p.label)}</button>`;
  }).join("");
  if (bar.dataset.key !== html) {
    bar.innerHTML = html;
    bar.dataset.key = html;
  }
}

export function renderOutline() {
  const tree = els.outlineTree;
  const root = layoutRoot();
  if (!tree || !root || !state.index) return;
  const { keep, matchedCount, active, notedSet, lensCode } = effectiveOutlineFilter();
  renderOutlineFilters(root, active, notedSet, lensCode);

  if (active !== "all" && matchedCount === 0) {
    const msg = active === "noted"
      ? "No personal notes in this subject yet. Add a note at the bottom of any topic."
      : `No ${escapeHtml(lensCode)} mapped topics match the current source filter.`;
    const emptyHtml = `<div class="ol-empty" role="status"><p>${msg}</p><button type="button" class="ol-empty-reset" data-ol-filter="all">Show all topics</button></div>`;
    if (tree.dataset.key !== emptyHtml) {
      tree.innerHTML = emptyHtml;
      tree.dataset.key = emptyHtml;
    }
    return;
  }

  let records = {};
  try { records = getReviseStore()?.cards || {}; } catch { records = {}; }
  const masteryMap = nodeMasteryMap(state.index, root, records);
  const activeAncestors = state.selected ? new Set(ancestorIds(state.index, state.selected)) : new Set();
  const ctx = {
    keep,
    forceExpand: active !== "all",
    masteryMap,
    notedSet,
    activeAncestors,
  };

  const activeEl = document.activeElement;
  const focusToggle = activeEl?.dataset?.olToggle || "";
  const focusSelect = !focusToggle && activeEl?.dataset?.olSelect ? activeEl.dataset.olSelect : "";
  const html = outlineRow(root, 0, new Set(), ctx);
  if (tree.dataset.key !== html) {
    tree.innerHTML = html;
    tree.dataset.key = html;
    const restore = focusToggle
      ? tree.querySelector(`[data-ol-toggle="${cssEscape(focusToggle)}"]`)
      : focusSelect
        ? tree.querySelector(`[data-ol-select="${cssEscape(focusSelect)}"]`)
        : null;
    restore?.focus({ preventScroll: true });
  }
}

export function flushOutlineScroll() {
  const id = state.outlineScrollTo;
  if (!id) return;
  state.outlineScrollTo = null;
  if (state.mode !== "subject") return;
  const row = els.outlineTree?.querySelector(`[data-ol-id="${cssEscape(id)}"]`);
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  row?.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
}

export function toggleExpanded(id) {
  if (!id || !state.index?.byId.has(id) || id === layoutRoot()) return;
  if (state.expanded.has(id)) {
    state.expanded.delete(id);
  } else {
    for (const a of ancestorIds(state.index, id)) state.expanded.add(a);
    state.expanded.add(id);
  }
  draw();
}

export function onOutlineClick(e) {
  const view = els.outlineView;
  if (!view || !view.contains(e.target)) return;
  const filterBtn = e.target.closest("[data-ol-filter]");
  if (filterBtn && view.contains(filterBtn)) {
    e.preventDefault();
    state.outlineFilter = filterBtn.dataset.olFilter || "all";
    if (els.outlineTree) els.outlineTree.dataset.key = "";
    draw();
    return;
  }
  const close = e.target.closest('[data-ol-act="close-drawer"]');
  if (close && view.contains(close)) {
    e.preventDefault();
    closeOutlineDrawer({ restoreFocus: true });
    return;
  }
  const toggle = e.target.closest("[data-ol-toggle]");
  if (toggle && view.contains(toggle)) {
    e.preventDefault();
    toggleExpanded(toggle.dataset.olToggle);
    return;
  }
  const sel = e.target.closest("[data-ol-select]");
  if (sel && view.contains(sel)) {
    const id = sel.dataset.olSelect;
    app.select(id, { toggle: false, push: true });
    if (isMobileViewport()) closeOutlineDrawer({ restoreFocus: false });
  }
}

export function expandAll() {
  if (state.mode === "overview") return;
  const root = layoutRoot();
  const allowed = root ? new Set(subtreeIds(state.index, root)) : null;
  for (const [id, kids] of state.index.children) {
    if (allowed && !allowed.has(id)) continue;
    if ((state.filter ? kids.filter((k) => state.filter.has(k)) : kids).length) state.expanded.add(id);
  }
  if (root) state.expanded.add(root);
  draw();
}

export function collapseAll() {
  if (state.mode === "overview") return;
  state.expanded = new Set();
  const root = layoutRoot();
  if (root) state.expanded.add(root);
  draw();
}

export function expandSubtree(id) {
  if (state.mode === "overview" && id !== state.index.rootId) {
    const subject = subjectOfNode(state.index, state.subjects, id);
    if (subject) {
      app.openSubject(subject.slug, { push: true });
      return;
    }
  }
  const walk = (cur) => {
    const kids = visibleKids(cur);
    if (!kids.length) return;
    state.expanded.add(cur);
    for (const kid of kids) walk(kid);
  };
  walk(id);
  draw();
}
