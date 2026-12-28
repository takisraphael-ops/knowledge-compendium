// Hash routing, subject lookup, selection state, and internal link handling.

import { ensureGlossaryBuilt } from "./derived.js";
import { restorePanelUi } from "./glossary-view.js";
import { hideGlossary, isGlossaryVisible, showGlossary } from "./glossary.js";
import { ancestorIds, subtreeIds } from "./model.js";
import { renderNav } from "./nav.js";
import { hideRevise, isReviseVisible, prepareToLeaveRevise, restoreRevise, showRevise } from "./revise.js";
import { formatHash, isUnder, parseHash, slugifyTitle, sortSubjects, subjectOfNode } from "./route.js";
import { app, els, state, ui } from "./state.js";

export function subjectBySlug(slug) {
  return state.subjects.find((s) => s.slug === slug) || null;
}

export function topicCountLabel(n) {
  const count = Number(n) || 0;
  return count === 1 ? "1 topic" : `${count} topics`;
}

export function subjectCountFor(id) {
  const found = state.subjects.find((s) => s.rootId === id);
  if (found) return found.count;
  return state.index ? subtreeIds(state.index, id).length : 0;
}

export function currentRoute() {
  const subject = subjectBySlug(state.slug);
  return {
    mode: state.mode,
    slug: state.slug,
    focusId: state.focusId,
    selectedId: state.selected,
    subjectRootId: subject?.rootId || null,
    glossSlug: state.glossSlug || null,
    glossBranch: state.glossBranch || null,
  };
}

export function normalizeHash(hash) {
  if (!hash || hash === "#") return "#/";
  return hash;
}

export function writeRoute({ push = false, hist = undefined } = {}) {
  if (ui.routeApplying || !state.index) return;
  const hash = formatHash(currentRoute());
  const st = hist === undefined
    ? (push ? null : (history.state && typeof history.state === "object" ? history.state : null))
    : hist;
  if (normalizeHash(location.hash) === normalizeHash(hash)) {
    if (hist !== undefined) history.replaceState(st, "", hash);
    return;
  }
  if (push) history.pushState(st, "", hash);
  else history.replaceState(st, "", hash);
}

export function buildSubjects() {
  if (!state.index) {
    state.subjects = [];
    return;
  }
  const rootId = state.index.rootId;
  const kids = state.index.children.get(rootId) || [];
  const list = [];
  const used = new Set();
  for (const id of kids) {
    const node = state.index.byId.get(id);
    const branchId = state.nodeBranch.get(id);
    let slug = branchId && branchId !== "tree" ? branchId : slugifyTitle(node?.title);
    if (used.has(slug)) slug = `${slug}-${id}`;
    used.add(slug);
    list.push({
      slug,
      rootId: id,
      title: node?.title || slug,
      count: subtreeIds(state.index, id).length,
      branchId: branchId || null,
    });
  }
  state.subjects = sortSubjects(list);
}

export function applyRoute({ restore = null } = {}) {
  if (!state.index) return;
  const parsed = parseHash(location.hash, { index: state.index, subjects: state.subjects, redirects: state.redirects });
  const canonical = formatHash({
    mode: parsed.mode,
    slug: parsed.slug,
    focusId: parsed.focusId,
    selectedId: parsed.selectedId,
    subjectRootId: subjectBySlug(parsed.slug)?.rootId || null,
    glossSlug: parsed.glossSlug || null,
    glossBranch: parsed.glossBranch || null,
  });
  if (normalizeHash(location.hash) !== normalizeHash(canonical)) {
    ui.routeApplying = true;
    history.replaceState(history.state, "", canonical);
    ui.routeApplying = false;
  }
  if (parsed.mode === "revise") {
    if (isGlossaryVisible()) hideGlossary();
    state.mode = "revise";
    state.glossSlug = null;
    state.glossBranch = null;
    showRevise();
    if (restore?.revise) restoreRevise(restore.revise);
    app.syncZenMode?.();
    renderNav();
    return;
  }
  if (parsed.mode === "glossary") {
    if (state.mode === "revise" || isReviseVisible()) {
      if (!prepareToLeaveRevise()) {
        ui.routeApplying = true;
        history.pushState(null, "", "#/revise");
        ui.routeApplying = false;
        return;
      }
      hideRevise();
    }
    state.mode = "glossary";
    state.glossSlug = parsed.glossSlug || null;
    state.glossBranch = parsed.glossBranch || null;
    const returnTo = history.state?.kcReturn || state.glossaryReturn || null;
    const forBtn = returnTo && (returnTo.kind === "topic" || returnTo.kind === "revise") ? returnTo : null;
    ensureGlossaryBuilt();
    showGlossary({ slug: state.glossSlug, branch: state.glossBranch, returnTo: forBtn });
    app.syncZenMode?.();
    renderNav();
    return;
  }
  if (state.mode === "revise" || isReviseVisible()) {
    if (!prepareToLeaveRevise()) {
      ui.routeApplying = true;
      history.pushState(null, "", "#/revise");
      ui.routeApplying = false;
      return;
    }
    hideRevise();
  }
  if (isGlossaryVisible()) hideGlossary();
  state.glossSlug = null;
  state.glossBranch = null;

  state.mode = parsed.mode;
  state.slug = parsed.slug;
  let focusId = parsed.mode === "overview"
    ? state.index.rootId
    : (parsed.focusId || subjectBySlug(parsed.slug)?.rootId || state.index.rootId);
  const subject = subjectBySlug(state.slug);
  if (state.mode === "subject" && subject && !isUnder(state.index, subject.rootId, focusId)) {
    focusId = subject.rootId;
  }
  state.focusId = focusId;
  let selected = parsed.selectedId && state.index.byId.has(parsed.selectedId) ? parsed.selectedId : null;
  if (selected && state.mode === "subject" && !isUnder(state.index, state.focusId, selected)) {
    state.focusId = subject?.rootId || state.focusId;
    if (!isUnder(state.index, state.focusId, selected)) selected = null;
  }
  if (state.mode === "subject" && !selected && state.focusId && state.index.byId.has(state.focusId)) {
    selected = state.focusId;
  }
  state.selected = selected;
  state.editing = false;
  if (restore?.kind === "topic") {
    state.depthOpen = !!restore.depthOpen;
    state.fullNotesOpen = !!restore.fullNotesOpen;
    state.showOriginal = !!restore.showOriginal;
    state.recallRevealedId = restore.recallRevealedId || null;
  } else {
    state.depthOpen = false;
    state.fullNotesOpen = false;
    state.showOriginal = false;
    state.recallRevealedId = null;
  }
  if (state.mode === "subject" && state.focusId) state.expanded.add(state.focusId);
  if (state.selected) {
    for (const a of ancestorIds(state.index, state.selected)) state.expanded.add(a);
    if (state.mode === "subject") state.outlineScrollTo = state.selected;
  }
  app.draw();
  app.renderPanel();
  app.syncZenMode?.();
  if (restore?.kind === "topic") {
    restorePanelUi(restore);
    requestAnimationFrame(() => restorePanelUi(restore));
  } else if (els.panel && state.mode === "subject") {
    els.panel.scrollTop = 0;
  }
}

export function openOverview({ push = true } = {}) {
  if (isReviseVisible()) {
    if (!prepareToLeaveRevise()) return;
    hideRevise();
  }
  if (isGlossaryVisible()) hideGlossary();
  state.glossSlug = null;
  state.glossBranch = null;

  state.mode = "overview";
  state.slug = null;
  state.focusId = state.index.rootId;
  state.selected = null;
  state.editing = false;
  state.depthOpen = false;
  state.fullNotesOpen = false;
  state.showOriginal = false;
  state.recallRevealedId = null;
  writeRoute({ push });
  app.draw();
  app.renderPanel();
  app.syncZenMode?.();
}

export function openSubject(slug, { focusId = null, selectedId = null, push = true } = {}) {
  if (isReviseVisible()) {
    if (!prepareToLeaveRevise()) return;
    hideRevise();
  }
  if (isGlossaryVisible()) hideGlossary();
  state.glossSlug = null;
  state.glossBranch = null;

  const subject = subjectBySlug(slug);
  if (!subject) {
    openOverview({ push });
    return;
  }
  const nextFocus = focusId && isUnder(state.index, subject.rootId, focusId) ? focusId : subject.rootId;
  state.mode = "subject";
  state.slug = slug;
  state.focusId = nextFocus;
  const nextSelected = selectedId && isUnder(state.index, nextFocus, selectedId) ? selectedId : nextFocus;
  state.selected = nextSelected;
  state.editing = false;
  state.depthOpen = false;
  state.fullNotesOpen = false;
  state.showOriginal = false;
  state.recallRevealedId = null;
  state.expanded.add(nextFocus);
  if (state.selected) {
    for (const a of ancestorIds(state.index, state.selected)) state.expanded.add(a);
    state.outlineScrollTo = state.selected;
  }
  writeRoute({ push });
  app.draw();
  app.renderPanel();
  app.syncZenMode?.();
  if (els.panel) els.panel.scrollTop = 0;
}

export function openNode(id, { push = true } = {}) {
  if (isReviseVisible()) {
    if (!prepareToLeaveRevise()) return;
    hideRevise();
  }

  if (!id || !state.index?.byId.has(id)) return;
  if (id === state.index.rootId) {
    openOverview({ push });
    return;
  }
  const subject = subjectOfNode(state.index, state.subjects, id);
  if (!subject) {
    openOverview({ push });
    return;
  }
  const keepFocus = state.mode === "subject" && state.slug === subject.slug && isUnder(state.index, state.focusId, id);
  const focusId = keepFocus ? state.focusId : subject.rootId;
  openSubject(subject.slug, { focusId, selectedId: id, push });
}

export function clearSelection({ push = true } = {}) {
  if (state.mode === "subject") return;
  if (!state.selected) return;
  state.lastPanelId = state.selected;
  state.selected = null;
  state.editing = false;
  state.depthOpen = false;
  state.fullNotesOpen = false;
  state.recallRevealedId = null;
  writeRoute({ push });
  app.draw();
  app.renderPanel();
}

export function select(id, { toggle = false, push = true } = {}) {
  if (!id || !state.index.byId.has(id)) return;
  if (state.mode === "overview" && id !== state.index.rootId) {
    const subject = subjectOfNode(state.index, state.subjects, id);
    if (subject) {
      openSubject(subject.slug, { push });
      return;
    }
  }
  if (state.mode === "subject" && state.focusId && !isUnder(state.index, state.focusId, id)) {
    openNode(id, { push });
    return;
  }
  if (id === state.index.rootId && state.mode === "overview") {
    state.selected = id;
    state.editing = false;
    state.depthOpen = false;
    state.fullNotesOpen = false;
    state.showOriginal = false;
    state.recallRevealedId = null;
    writeRoute({ push });
    app.draw();
    app.renderPanel();
    return;
  }
  state.selected = id;
  state.editing = false;
  state.depthOpen = false;
  state.fullNotesOpen = false;
  state.showOriginal = false;
  state.recallRevealedId = null;
  const kids = app.visibleKids(id);
  const canToggle = toggle && kids.length && id !== app.layoutRoot();
  const closing = canToggle && state.expanded.has(id);
  if (closing) {
    state.expanded.delete(id);
  } else {
    for (const a of ancestorIds(state.index, id)) state.expanded.add(a);
    if (canToggle) state.expanded.add(id);
  }
  writeRoute({ push });
  if (state.mode === "subject") state.outlineScrollTo = id;
  app.draw();
  app.renderPanel();
  if (els.panel) els.panel.scrollTop = 0;
}

export function sameAppUrl(href) {
  try {
    const url = new URL(href, location.href);
    if (url.origin !== location.origin) return false;
    const norm = (path) => path.replace(/\/index\.html$/i, "/").replace(/\/+$/, "") || "/";
    return norm(url.pathname) === norm(location.pathname);
  } catch {
    return false;
  }
}

export function onAppLinkClick(e) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const link = e.target.closest("a[href]");
  if (!link) return;
  if (link.classList.contains("kc-abbr") || link.classList.contains("kc-abbr-tip-link")) return;
  if (!sameAppUrl(link.href)) return;
  const url = new URL(link.href, location.href);
  if (!url.hash) return;
  e.preventDefault();
  ui.routeApplying = false;
  const target = normalizeHash(url.hash);
  if (normalizeHash(location.hash) !== target) history.pushState(null, "", target);
  applyRoute();
}
