// Global keyboard shortcuts, modal dispatch, and top-level DOM event wiring.

import { bindAbbrTooltips, setGlossaryOpener } from "./abbr.js";
import { refreshDueBadge } from "./derived.js";
import { onDiagramClick, onDiagramLightboxClick, onDiagramLightboxKey } from "./diagram-lightbox.js";
import { confirmDelete, moveTo, saveForm } from "./editor.js";
import { confirmDiscard, confirmImport, discardEdits, exportEdits, openImport } from "./edits-overlay.js";
import { renderGistSyncSection } from "./gist-sync.js";
import { leaveRevise, onGlossaryClick, openGlossary, openRevise } from "./glossary-view.js";
import { glossarySlug, initGlossary, isGlossaryVisible } from "./glossary.js";
import {
  draw,
  ensureVisible,
  fit,
  layoutRoot,
  revealBranch,
  setAutoFold,
  syncAutoFoldButtons,
  visibleKids,
  zoomAt,
} from "./map-view.js";
import { ancestorIds, editCount, idsPassingDocFilter, orphanIds } from "./model.js";
import { clearSourceFilter, closeUtilMenu, onBreadcrumbClick, onSubjectSwitch, setUtilMenu } from "./nav.js";
import { collapseAll, expandAll, onOutlineClick, setViewMode, updateViewSwitch } from "./outline-view.js";
import { onOverviewClick } from "./overview-view.js";
import {
  closeInbox,
  flushPersonalNote,
  inboxShortcut,
  onInboxClick,
  onInboxSubmit,
  onPersonalNoteInput,
  openInbox,
  paintInboxBadge,
  renderInbox,
} from "./personal-notes.js";
import {
  ensureGistSync,
  exportStudyProgress,
  importStudyProgressFile,
  noteProgressTouched,
  onGistAction,
  onGistChange,
  openGistSyncDialog,
  promptImportProgress,
} from "./progress-io.js";
import { initRevise, isReviseVisible, prepareToLeaveRevise } from "./revise.js";
import { isUnder } from "./route.js";
import { applyRoute, clearSelection, onAppLinkClick, openNode, writeRoute } from "./router.js";
import {
  hideSearchDropdown,
  markCurrentHit,
  renderSearchDropdown,
  runSearch,
  searchIsActive,
  stepHit,
  visibleDropdownHits,
} from "./search-ui.js";
import { $, app, els, nodeButtons, state, ui } from "./state.js";
import {
  closeMoreMenu,
  fillFullNotes,
  initRailCollapsed,
  onPanelClick,
  renderPanel,
  syncPanelStickyHeight,
  syncPhoneReaderChrome,
  updateRailCurrent,
  wirePanelResize,
} from "./topic-panel.js";
import { closeModal, cssEscape, toast } from "./ui-kit.js";

export function onModalClick(e) {
  if (e.target === els.modal) {
    closeModal();
    return;
  }
  const btn = e.target.closest("[data-act]");
  if (!btn) return;
  const act = btn.dataset.act;
  if (act === "modal-close") closeModal();
  else if (act === "confirm-delete") confirmDelete();
  else if (act === "confirm-discard") confirmDiscard();
  else if (act === "confirm-import") confirmImport();
  else if (act === "move-to") moveTo(btn.dataset.id);
}

export function isTypingTarget(el) {
  if (!el || el === document.body || el === document.documentElement) return false;
  const tag = el.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (el.isContentEditable) return true;
  return false;
}

export function focusSearchFromShortcut(e) {
  if (!els.search || els.app?.hidden) return false;
  if (isReviseVisible() || isGlossaryVisible() || !els.modal.hidden) return false;
  const el = document.activeElement;
  const typing = isTypingTarget(el);
  const chord = (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k";
  const slash = e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey;
  if (!chord && !slash) return false;
  if (slash && typing) return false;
  if (chord && typing && el !== els.search) return false;
  e.preventDefault();
  els.search.focus();
  els.search.select();
  return true;
}

export function treeKeysAllowed() {
  if (!state.index || els.app?.hidden) return false;
  if (state.mode !== "subject") return false;
  if (isReviseVisible() || isGlossaryVisible()) return false;
  if (!els.modal.hidden || state.editing) return false;
  const el = document.activeElement;
  if (el === els.panelResizer) return false;
  if (isTypingTarget(el)) return false;
  return true;
}

export function panelKeysAllowed() {
  if (!state.index || els.app?.hidden) return false;
  if (state.mode !== "subject" && state.mode !== "overview") return false;
  if (isReviseVisible() || isGlossaryVisible()) return false;
  if (!els.modal.hidden || state.editing) return false;
  if (isTypingTarget(document.activeElement)) return false;
  return true;
}

export function visibleTopicIds() {
  const root = layoutRoot();
  if (!root) return [];
  const out = [];
  const walk = (id, seen) => {
    if (!id || seen.has(id)) return;
    seen.add(id);
    out.push(id);
    const open = id === root || state.expanded.has(id);
    if (!open) return;
    for (const kid of visibleKids(id)) walk(kid, seen);
  };
  walk(root, new Set());
  return out;
}

export function moveSelection(id, { push = false } = {}) {
  if (!id || !state.index?.byId.has(id)) return;
  const root = layoutRoot();
  if (state.mode === "subject" && root && id !== root && !isUnder(state.index, root, id)) return;
  state.selected = id;
  state.lastPanelId = id;
  state.editing = false;
  state.depthOpen = false;
  state.fullNotesOpen = false;
  state.showOriginal = false;
  for (const a of ancestorIds(state.index, id)) state.expanded.add(a);
  els.hint.hidden = true;
  writeRoute({ push });
  if (state.mode === "subject" && state.viewMode === "outline") state.outlineScrollTo = id;
  draw();
  renderPanel();
  if (state.viewMode !== "outline") {
    revealBranch(id);
    requestAnimationFrame(() => ensureVisible(id));
  }
  focusSelectedTopic(id);
}

export function focusSelectedTopic(id) {
  if (state.viewMode === "outline") {
    els.outlineTree?.querySelector(`[data-ol-select="${cssEscape(id)}"]`)?.focus({ preventScroll: true });
    return;
  }
  nodeButtons.get(id)?.focus({ preventScroll: true });
}

export function expandSelectedNode() {
  const id = state.selected;
  if (!id) return;
  const kids = visibleKids(id);
  if (!kids.length) return;
  const root = layoutRoot();
  const open = id === root || state.expanded.has(id);
  if (!open) {
    state.expanded.add(id);
    draw();
    return;
  }
  moveSelection(kids[0], { push: false });
}

export function collapseSelectedNode() {
  const id = state.selected;
  if (!id) return;
  const kids = visibleKids(id);
  const root = layoutRoot();
  const open = id === root || state.expanded.has(id);
  if (id !== root && open && kids.length) {
    state.expanded.delete(id);
    draw();
    return;
  }
  const parent = state.index.byId.get(id)?.parentId;
  if (!parent || !state.index.byId.has(parent)) return;
  if (root && parent !== root && !isUnder(state.index, root, parent)) return;
  moveSelection(parent, { push: false });
}

export function onTreeArrow(key) {
  const ids = visibleTopicIds();
  if (!ids.length) return;
  const idx = state.selected ? ids.indexOf(state.selected) : -1;
  if (key === "ArrowDown") {
    const next = idx < 0 ? 0 : Math.min(ids.length - 1, idx + 1);
    if (idx < 0 || next !== idx) moveSelection(ids[next], { push: false });
    return;
  }
  if (key === "ArrowUp") {
    const next = idx < 0 ? ids.length - 1 : Math.max(0, idx - 1);
    if (idx < 0 || next !== idx) moveSelection(ids[next], { push: false });
    return;
  }
  if (idx < 0) {
    moveSelection(ids[0], { push: false });
    return;
  }
  if (key === "ArrowRight") expandSelectedNode();
  else collapseSelectedNode();
}

export function toggleReadingPanel() {
  if (state.selected) {
    clearSelection({ push: false });
    return;
  }
  const id = state.lastPanelId;
  if (id && state.index?.byId.has(id)) openNode(id, { push: false });
}

export function wireChrome() {
  bindAbbrTooltips();
  ensureGistSync();
  initRevise({
    els: { revise: els.revise, reviseBtn: els.reviseBtn },
    getState: () => state,
    openNode,
    leaveRevise,
    toast,
    exportStudyProgress,
    promptImportProgress,
    gistSyncHtml: () => renderGistSyncSection(ensureGistSync().view()),
    onDueChange: () => refreshDueBadge({ redrawOverview: false }),
    onStudyDataChanged: () => {
      refreshDueBadge();
      noteProgressTouched();
    },
  });
  initGlossary({
    els: { glossary: els.glossary, glossaryBtn: els.glossaryBtn },
  });
  setGlossaryOpener(({ key, branch }) => {
    openGlossary({ slug: key ? glossarySlug(key) : null, branch: branch || null, push: true });
  });
  paintInboxBadge();
  els.inboxBtn?.addEventListener("click", () => {
    if (ui.inboxOpen) closeInbox();
    else openInbox();
  });
  els.inbox?.addEventListener("click", onInboxClick);
  els.inbox?.addEventListener("submit", onInboxSubmit);
  els.inbox?.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    e.preventDefault();
    if (ui.inboxEditingId) {
      ui.inboxEditingId = null;
      renderInbox();
      return;
    }
    closeInbox();
  });
  els.reviseBtn?.addEventListener("click", () => {
    if (state.mode === "revise") {
      if (!prepareToLeaveRevise()) return;
      leaveRevise();
    } else openRevise({ push: true });
  });
  els.glossaryBtn?.addEventListener("click", () => {
    if (state.mode === "glossary" && !state.glossSlug) {
      els.glossary?.querySelector(".gloss-page")?.scrollTo?.(0, 0);
      return;
    }
    openGlossary({ push: true });
  });
  els.glossary?.addEventListener("click", onGlossaryClick);
  initRailCollapsed();
  wirePanelResize();
  els.panel.addEventListener("scroll", updateRailCurrent, { passive: true });
  els.panel.addEventListener("click", onPanelClick);
  document.addEventListener("click", onDiagramClick);
  $("diagram-lightbox")?.addEventListener("click", onDiagramLightboxClick);
  document.addEventListener("keydown", onDiagramLightboxKey, true);
  els.panel.addEventListener("input", onPersonalNoteInput);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushPersonalNote();
  });
  window.addEventListener("pagehide", () => flushPersonalNote());
  els.panel.addEventListener("click", onAppLinkClick);
  document.addEventListener("click", (e) => {
    const wrap = els.panel?.querySelector(".panel-more");
    if (!wrap || wrap.contains(e.target)) return;
    closeMoreMenu();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeMoreMenu();
  });
  window.addEventListener("resize", () => {
    syncPanelStickyHeight();
    syncPhoneReaderChrome();
  });
  els.breadcrumb?.addEventListener("click", onBreadcrumbClick);
  els.subjectSwitch?.addEventListener("change", onSubjectSwitch);
  window.addEventListener("popstate", (e) => {
    if (!state.index) return;
    const restore = e.state?.kcRestore || null;
    applyRoute({ fitMap: !restore, restore });
  });
  els.panel.addEventListener("toggle", (e) => {
    const det = e.target.closest?.("details.full-notes");
    if (!det || !els.panel.contains(det)) return;
    state.fullNotesOpen = det.open;
    if (det.open) {
      const node = state.index.byId.get(state.selected);
      if (node) fillFullNotes(node);
    }
  }, true);
  els.modal.addEventListener("click", onModalClick);
  els.search.addEventListener("input", () => {
    state.query = els.search.value;
    clearTimeout(ui.searchTimer);
    ui.searchTimer = setTimeout(() => runSearch(), 140);
  });
  els.search.addEventListener("focus", () => {
    renderSearchDropdown();
  });
  els.search.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && els.searchResults && !els.searchResults.hidden) {
      e.stopPropagation();
      e.preventDefault();
      hideSearchDropdown();
      return;
    }
    const list = visibleDropdownHits();
    if (!list.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const dir = e.key === "ArrowDown" ? 1 : -1;
      state.hitCursor = (state.hitCursor + dir + list.length) % list.length;
      renderSearchDropdown();
      els.searchResults.hidden = false;
      els.searchResults.querySelector(".sr-item.active")?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") {
      e.preventDefault();
      const hit = list[state.hitCursor] || list[0];
      if (hit?.id) {
        openNode(hit.id, { push: true });
        if (state.hits.length) markCurrentHit();
      }
      hideSearchDropdown();
    }
  });
  els.searchResults?.addEventListener("mousedown", (e) => {
    if (e.target.closest(".sr-pill, .sr-item")) e.preventDefault();
  });
  els.searchResults?.addEventListener("click", (e) => {
    const pill = e.target.closest?.("[data-sr-filter]");
    if (pill) {
      state.searchFilter = pill.dataset.srFilter || "all";
      runSearch({ focus: false });
      if (els.searchResults) els.searchResults.hidden = false;
      return;
    }
    const btn = e.target.closest?.(".sr-item");
    if (!btn) return;
    const idx = Number(btn.dataset.srIndex);
    const id = btn.dataset.srId;
    if (!Number.isNaN(idx)) state.hitCursor = idx;
    if (id) {
      openNode(id, { push: true });
      if (state.hits.length) markCurrentHit();
    }
    hideSearchDropdown();
  });
  $("match-prev").addEventListener("click", () => stepHit(-1));
  $("match-next").addEventListener("click", () => stepHit(1));
  els.docFilter.addEventListener("change", () => {
    state.doc = els.docFilter.value;
    state.filter = idsPassingDocFilter(state.index, state.doc);
    draw();
    if (searchIsActive()) runSearch({ focus: false });
    else fit();
  });
  $("source-empty-clear")?.addEventListener("click", () => clearSourceFilter());
  $("expand-all").addEventListener("click", expandAll);
  $("collapse-all").addEventListener("click", collapseAll);
  $("outline-expand")?.addEventListener("click", expandAll);
  $("outline-collapse")?.addEventListener("click", collapseAll);
  $("autofold-btn")?.addEventListener("click", () => setAutoFold(!state.autoFold));
  $("outline-autofold")?.addEventListener("click", () => setAutoFold(!state.autoFold));
  els.viewMap?.addEventListener("click", () => setViewMode("map"));
  els.viewOutline?.addEventListener("click", () => setViewMode("outline"));
  els.overviewGrid?.addEventListener("click", onOverviewClick);
  els.outlineView?.addEventListener("click", onOutlineClick);
  syncAutoFoldButtons();
  updateViewSwitch();
  $("zoom-in").addEventListener("click", () => {
    const r = els.viewport.getBoundingClientRect();
    zoomAt(r.width / 2, r.height / 2, state.cam.k * 1.15);
  });
  $("zoom-out").addEventListener("click", () => {
    const r = els.viewport.getBoundingClientRect();
    zoomAt(r.width / 2, r.height / 2, state.cam.k / 1.15);
  });
  $("fit").addEventListener("click", () => {
    state.userMoved = false;
    fit();
  });
  els.editsBtn.addEventListener("click", () => {
    const n = editCount(state.edits);
    const orphans = orphanIds(state.index);
    els.editsMenu.innerHTML = `
      <p>${n ? `${n} change${n === 1 ? "" : "s"} on this device` : "No edits on this device yet"}.</p>
      ${state.editsUnreadable ? `<p class="banner">Saved edits could not be decrypted with this passphrase. Discard them to start again.</p>` : ""}
      ${orphans.length ? `<p class="muted">${orphans.length} topic${orphans.length === 1 ? "" : "s"} with a missing parent.</p>` : ""}
      <button type="button" id="export-edits">Export edits</button>
      <button type="button" id="import-edits">Import edits</button>
      <button type="button" id="discard-edits" ${n || state.editsUnreadable ? "" : "disabled"}>Discard edits</button>
      <p class="muted">Export writes plaintext JSON so you can merge it into the master notes. It is not encrypted.</p>
      <hr class="menu-rule">
      <p class="menu-label">Study progress</p>
      <button type="button" id="export-progress">Export progress</button>
      <button type="button" id="export-progress-plain">Export plain JSON</button>
      <button type="button" id="import-progress">Import progress</button>
      <button type="button" id="open-gist-sync">Cloud sync…</button>
      <p class="muted">Encrypted export uses this unlock. Plain JSON is readable by anyone with the file. Personal notes and quick captures are included.</p>`;
    els.editsMenu.hidden = !els.editsMenu.hidden;
    if (!els.editsMenu.hidden) closeUtilMenu();
    $("export-edits").onclick = exportEdits;
    $("import-edits").onclick = openImport;
    $("discard-edits").onclick = discardEdits;
    $("export-progress").onclick = () => exportStudyProgress({ plain: false });
    $("export-progress-plain").onclick = () => exportStudyProgress({ plain: true });
    $("import-progress").onclick = () => promptImportProgress();
    $("open-gist-sync").onclick = () => openGistSyncDialog();
  });
  els.progressFile?.addEventListener("change", () => {
    const file = els.progressFile.files?.[0];
    els.progressFile.value = "";
    if (file) importStudyProgressFile(file);
  });
  els.gistStatus?.addEventListener("click", () => {
    const view = ensureGistSync().view();
    if (view.phase === "error") openGistSyncDialog();
    else ensureGistSync().syncNow();
  });
  document.addEventListener("click", (e) => {
    const btn = e.target.closest?.("[data-gist]");
    if (!btn || btn.dataset.gist === "auto") return;
    e.preventDefault();
    onGistAction(btn);
  });
  document.addEventListener("change", onGistChange);
  els.utilToggle?.addEventListener("click", () => {
    const open = Boolean(els.utilMenu?.hidden);
    setUtilMenu(open);
    if (open) els.editsMenu.hidden = true;
  });
  document.addEventListener("click", (e) => {
    if (els.utilMenu && !els.utilMenu.hidden && !e.target.closest("#util-menu, #util-toggle")) {
      closeUtilMenu();
    }
    if (!els.editsMenu.hidden && !e.target.closest("#edits-menu") && e.target !== els.editsBtn) {
      els.editsMenu.hidden = true;
    }
    if (els.searchResults && !els.searchResults.hidden && !e.target.closest(".search-wrap, .sr-pill, .sr-item")) {
      hideSearchDropdown();
    }
  });
  $("util-export-progress")?.addEventListener("click", () => {
    closeUtilMenu();
    exportStudyProgress({ plain: false });
  });
  $("util-import-progress")?.addEventListener("click", () => {
    closeUtilMenu();
    promptImportProgress();
  });
  els.lockBtn.addEventListener("click", app.lock);
  document.addEventListener("keydown", (e) => {
    if (focusSearchFromShortcut(e)) return;
    if (inboxShortcut(e)) return;
    const typing = isTypingTarget(document.activeElement);
    if (e.key === "Escape") {
      if (ui.inboxOpen) {
        closeInbox();
        return;
      }
      if (!els.modal.hidden) closeModal();
      else if (els.utilMenu && !els.utilMenu.hidden) {
        closeUtilMenu();
        els.utilToggle?.focus();
      } else if (state.editing) {
        state.editing = false;
        renderPanel();
      } else if (state.selected) {
        clearSelection({ push: true });
      } else if (els.search.value) {
        els.search.value = "";
        state.query = "";
        runSearch({ focus: false });
      }
    } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && state.editing) {
      saveForm();
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowRight") {
      if (e.defaultPrevented || !treeKeysAllowed()) return;
      e.preventDefault();
      onTreeArrow(e.key);
    } else if ((e.key === "[" || e.key === "]") && !e.metaKey && !e.ctrlKey && !e.altKey) {
      if (!panelKeysAllowed()) return;
      e.preventDefault();
      toggleReadingPanel();
    } else if (!typing && e.key === "+" ) {
      const r = els.viewport.getBoundingClientRect();
      zoomAt(r.width / 2, r.height / 2, state.cam.k * 1.15);
    } else if (!typing && e.key === "-" ) {
      const r = els.viewport.getBoundingClientRect();
      zoomAt(r.width / 2, r.height / 2, state.cam.k / 1.15);
    }
  });
  window.addEventListener("resize", () => {
    if (!state.userMoved) fit();
  });
}
