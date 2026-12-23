// Accessible outline view, expand/collapse all, and map/outline mode switch.

import { ancestorIds, subtreeIds } from "./model.js";
import { escapeHtml, highlightTitle } from "./notes.js";
import { renderOverview } from "./overview-view.js";
import { VIEW_MODE_KEY } from "./progress.js";
import { subjectOfNode } from "./route.js";
import { app, els, state } from "./state.js";
import { cssEscape } from "./ui-kit.js";

export function updateViewSwitch() {
  if (!els.viewSwitch) return;
  els.viewSwitch.hidden = state.mode !== "subject";
  const map = state.viewMode !== "outline";
  els.viewMap?.setAttribute("aria-pressed", map ? "true" : "false");
  els.viewOutline?.setAttribute("aria-pressed", map ? "false" : "true");
}

export function setViewMode(mode) {
  if (mode !== "map" && mode !== "outline") return;
  if (state.viewMode === mode) return;
  state.viewMode = mode;
  try { localStorage.setItem(VIEW_MODE_KEY, mode); } catch { /* ignore */ }
  if (mode === "outline" && state.selected) state.outlineScrollTo = state.selected;
  updateViewSwitch();
  app.draw();
  if (mode === "map") {
    state.userMoved = false;
    requestAnimationFrame(() => app.fit());
  }
}

export function syncSurface() {
  const overview = state.mode === "overview";
  const outline = state.mode === "subject" && state.viewMode === "outline";
  const hideMap = overview || outline;
  if (els.viewport) {
    els.viewport.hidden = overview;
    els.viewport.classList.toggle("is-concealed", outline);
    if (hideMap) els.viewport.setAttribute("aria-hidden", "true");
    else els.viewport.removeAttribute("aria-hidden");
  }
  for (const el of document.querySelectorAll(".map-controls")) el.hidden = hideMap;
  if (els.hint) els.hint.hidden = hideMap || Boolean(state.selected);
  if (els.overviewGrid) els.overviewGrid.hidden = !overview;
  if (els.outlineView) els.outlineView.hidden = !outline;
  updateViewSwitch();
  app.syncAutoFoldButtons();
  if (overview) renderOverview();
  if (outline) renderOutline();
  else if (els.outlineTree) els.outlineTree.dataset.key = "";
  flushOutlineScroll();
  app.syncPhoneReaderChrome();
}

export function outlineRow(id, depth, seen = new Set()) {
  if (!id || seen.has(id) || depth > 80) return "";
  seen.add(id);
  const node = state.index.byId.get(id);
  if (!node) return "";
  const kids = app.visibleKids(id);
  const isRoot = id === app.layoutRoot();
  const open = isRoot || state.expanded.has(id);
  const color = app.branchColor(id);
  const selected = id === state.selected ? " selected" : "";
  const chevron = !isRoot && kids.length
    ? `<button type="button" class="ol-chevron" data-ol-toggle="${escapeHtml(id)}" aria-expanded="${open ? "true" : "false"}" aria-label="${open ? "Collapse" : "Expand"}"><span class="chev" aria-hidden="true"></span></button>`
    : `<span class="ol-chevron-spacer" aria-hidden="true"></span>`;
  const badge = !open && kids.length ? `<span class="ol-badge">${kids.length}</span>` : "";
  const row = `<div class="ol-row${selected}" role="treeitem" data-ol-id="${escapeHtml(id)}" aria-selected="${selected ? "true" : "false"}" aria-expanded="${kids.length ? String(open) : "false"}" style="--depth:${depth};--c:${color}"><span class="ol-accent" aria-hidden="true"></span>${chevron}<button type="button" class="ol-label" data-ol-select="${escapeHtml(id)}"><span class="dot" style="--c:${color}" aria-hidden="true"></span><span class="ol-title">${highlightTitle(node.title, state.query)}</span>${badge}</button></div>`;
  const children = open && kids.length
    ? `<div class="ol-children" role="group">${kids.map((kid) => outlineRow(kid, depth + 1, seen)).join("")}</div>`
    : "";
  return row + children;
}

export function renderOutline() {
  const tree = els.outlineTree;
  const root = app.layoutRoot();
  if (!tree || !root || !state.index) return;
  const active = document.activeElement;
  const focusToggle = active?.dataset?.olToggle || "";
  const focusSelect = !focusToggle && active?.dataset?.olSelect ? active.dataset.olSelect : "";
  const html = outlineRow(root, 0);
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
  if (state.mode !== "subject" || state.viewMode !== "outline") return;
  const row = els.outlineTree?.querySelector(`[data-ol-id="${cssEscape(id)}"]`);
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  row?.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
}

export function toggleExpanded(id) {
  if (!id || !state.index?.byId.has(id) || id === app.layoutRoot()) return;
  if (state.expanded.has(id)) {
    state.expanded.delete(id);
  } else {
    for (const a of ancestorIds(state.index, id)) state.expanded.add(a);
    state.expanded.add(id);
    app.autoFoldAlongPath(id);
  }
  app.draw();
}

export function onOutlineClick(e) {
  const view = els.outlineView;
  if (!view || !view.contains(e.target)) return;
  const toggle = e.target.closest("[data-ol-toggle]");
  if (toggle && view.contains(toggle)) {
    e.preventDefault();
    toggleExpanded(toggle.dataset.olToggle);
    return;
  }
  const sel = e.target.closest("[data-ol-select]");
  if (sel && view.contains(sel)) app.select(sel.dataset.olSelect, { toggle: false, push: true });
}

export function expandAll() {
  if (state.mode === "overview") return;
  const root = app.layoutRoot();
  const allowed = root ? new Set(subtreeIds(state.index, root)) : null;
  for (const [id, kids] of state.index.children) {
    if (allowed && !allowed.has(id)) continue;
    if ((state.filter ? kids.filter((k) => state.filter.has(k)) : kids).length) state.expanded.add(id);
  }
  if (root) state.expanded.add(root);
  app.draw();
  state.userMoved = false;
  app.fit();
}

export function collapseAll() {
  if (state.mode === "overview") return;
  state.expanded = new Set();
  const root = app.layoutRoot();
  if (root) state.expanded.add(root);
  app.draw();
  state.userMoved = false;
  app.fit();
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
    const kids = app.visibleKids(cur);
    if (!kids.length) return;
    state.expanded.add(cur);
    for (const kid of kids) walk(kid);
  };
  walk(id);
  app.autoFoldAlongPath(id);
  app.draw();
}
