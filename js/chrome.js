// Global keyboard shortcuts, modal dispatch, and top-level DOM event wiring.

import { bindAbbrTooltips, setGlossaryOpener } from "./abbr.js";
import { refreshDueBadge, syncActiveLens } from "./derived.js";
import { isDiagramLightboxOpen, onDiagramClick, onDiagramLightboxClick, onDiagramLightboxKey, wireDiagramLightbox } from "./diagram-lightbox.js";
import { confirmDelete, moveTo, saveForm } from "./editor.js";
import { confirmDiscard, confirmImport, discardEdits, exportEdits, openImport } from "./edits-overlay.js";
import { renderGistSyncSection } from "./gist-sync.js";
import { leaveRevise, onGlossaryClick, openGlossary, openRevise } from "./glossary-view.js";
import { glossarySlug, initGlossary, isGlossaryVisible } from "./glossary.js";
import { ancestorIds, editCount, idsPassingDocFilter, orphanIds } from "./model.js";
import { clearSourceFilter, closeUtilMenu, onBreadcrumbClick, onSubjectSwitch, setUtilMenu } from "./nav.js";
import {
  closeOutlineDrawer,
  collapseAll,
  draw,
  expandAll,
  layoutRoot,
  onOutlineClick,
  toggleOutlineSidebar,
  visibleKids,
} from "./outline-view.js";
import { onOverviewClick } from "./overview-view.js";
import {
  appendPersonalNote,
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
import { getBacklinks } from "./knowledge-graph.js";
import { hideLinkPeek, initLinkPeek, isLinkPeekOpen } from "./link-peek.js";
import { applyZenMode, computeTopicMeta, readZenMode, writeZenMode } from "./reader-enhance.js";
import { applyTextSize, nextTextSize, wireReadingProgress, writeTextSize } from "./reader-polish.js";
import { initRevise, isReviseVisible, prepareToLeaveRevise } from "./revise.js";
import { isUnder, subjectOfNode } from "./route.js";
import { applyRoute, onAppLinkClick, openNode, writeRoute } from "./router.js";
import {
  activatePaletteItem,
  closePalette,
  movePaletteCursor,
  openPalette,
  runSearch,
  searchIsActive,
} from "./search-ui.js";
import { $, app, els, state, ui } from "./state.js";
import {
  closeMoreMenu,
  fillFullNotes,
  initRailCollapsed,
  initRecallMode,
  onPanelClick,
  renderPanel,
  syncPanelStickyHeight,
  syncPracticeToggle,
  updateRailCurrent,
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
  if (!els.palette || !els.search || els.app?.hidden) return false;
  if (!els.modal.hidden) return false;
  const el = document.activeElement;
  const typing = isTypingTarget(el);
  const chord = (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k";
  const slash = e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey;
  if (!chord && !slash) return false;
  if (slash && (typing || els.palette.open || isReviseVisible() || isGlossaryVisible())) return false;
  if (chord && typing && el !== els.search) return false;
  e.preventDefault();
  if (els.palette.open) {
    els.search.focus();
    els.search.select();
  } else {
    openPalette();
  }
  return true;
}

export function treeKeysAllowed() {
  if (!state.index || els.app?.hidden) return false;
  if (state.mode !== "subject") return false;
  if (isReviseVisible() || isGlossaryVisible()) return false;
  if (!els.modal.hidden || els.palette?.open || state.editing) return false;
  if (isTypingTarget(document.activeElement)) return false;
  return true;
}

export function panelKeysAllowed() {
  if (!state.index || els.app?.hidden) return false;
  if (state.mode !== "subject") return false;
  if (isReviseVisible() || isGlossaryVisible()) return false;
  if (!els.modal.hidden || els.palette?.open || state.editing) return false;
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
  state.recallRevealedId = null;
  for (const a of ancestorIds(state.index, id)) state.expanded.add(a);
  writeRoute({ push });
  if (state.mode === "subject") state.outlineScrollTo = id;
  draw();
  renderPanel();
  if (els.panel) els.panel.scrollTop = 0;
  focusSelectedTopic(id);
}

export function focusSelectedTopic(id) {
  els.outlineTree?.querySelector(`[data-ol-select="${cssEscape(id)}"]`)?.focus({ preventScroll: true });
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
  toggleOutlineSidebar();
}

export function syncZenMode() {
  const active = Boolean(state.zenMode && state.mode === "subject" && !state.editing && !els.panel?.hidden);
  return applyZenMode(active, { doc: document, panelEl: els.panel, exitBtn: els.zenExit });
}

export function toggleZenMode(force) {
  const next = typeof force === "boolean" ? force : !state.zenMode;
  state.zenMode = writeZenMode(localStorage, next);
  syncZenMode();
  syncPanelStickyHeight();
  app.syncReadingProgress?.();
  return state.zenMode;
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
    onLensChange: (lensId) => syncActiveLens(lensId),
    appendTopicNote: appendPersonalNote,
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
    closeUtilMenu();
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
    closeUtilMenu();
    if (state.mode === "glossary" && !state.glossSlug) {
      els.glossary?.querySelector(".gloss-page")?.scrollTo?.(0, 0);
      return;
    }
    openGlossary({ push: true });
  });
  els.glossary?.addEventListener("click", onGlossaryClick);
  initRailCollapsed();
  initRecallMode();
  state.zenMode = readZenMode(localStorage);
  app.syncZenMode = syncZenMode;
  app.toggleZenMode = toggleZenMode;
  app.hideLinkPeek = hideLinkPeek;
  els.zenExit?.addEventListener("click", () => toggleZenMode(false));
  wireDiagramLightbox();
  initLinkPeek({
    panelEl: els.panel,
    getCurrentNodeId: () => state.selected,
    getTargetMeta: (targetId) => {
      const node = state.index?.byId.get(targetId);
      if (!node || !state.index) return null;
      const tgt = subjectOfNode(state.index, state.subjects, targetId);
      const cur = state.selected ? subjectOfNode(state.index, state.subjects, state.selected) : null;
      const subjectId = tgt?.slug || tgt?.branchId || "";
      const curId = cur?.slug || cur?.branchId || "";
      const meta = computeTopicMeta(node);
      return {
        title: node.title || targetId,
        summary: node.summary || "",
        subjectId,
        subjectSlug: tgt?.slug || subjectId,
        subjectTitle: tgt?.title || subjectId || "Topic",
        isCrossBranch: Boolean(subjectId && curId && subjectId !== curId),
        readMinutes: meta.readMinutes,
        diagramCount: meta.diagramCount,
        puzzleCount: meta.puzzleCount,
        backlinkCount: getBacklinks(state.backlinks, targetId).length,
      };
    },
  });
  els.textSizeBtn?.addEventListener("click", () => {
    const next = nextTextSize(document.documentElement.dataset.textSize);
    writeTextSize(localStorage, next);
    applyTextSize(next, document, els.textSizeBtn);
    syncPanelStickyHeight();
    app.syncReadingProgress?.();
  });
  const readingBar = wireReadingProgress({
    panelEl: els.panel,
    barEl: els.readingProgress,
    isVisible: () => state.mode === "subject" && Boolean(state.selected) && !state.editing && !els.panel?.hidden,
  });
  app.syncReadingProgress = () => readingBar.update();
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
    readingBar.update();
  });
  els.breadcrumb?.addEventListener("click", onBreadcrumbClick);
  els.subjectSwitch?.addEventListener("change", onSubjectSwitch);
  window.addEventListener("popstate", (e) => {
    if (!state.index) return;
    const restore = e.state?.kcRestore || null;
    applyRoute({ restore });
  });
  els.panel.addEventListener("toggle", (e) => {
    const det = e.target.closest?.("details.source-notes, details.full-notes");
    if (det && els.panel.contains(det)) {
      state.fullNotesOpen = det.open;
      if (det.open) {
        const node = state.index.byId.get(state.selected);
        if (node) fillFullNotes(node);
      }
      return;
    }
    if (e.target.matches?.("details.practice-item")) {
      syncPracticeToggle(e.target.closest("#panel-practice"));
    }
  }, true);
  els.modal.addEventListener("click", onModalClick);
  els.searchTrigger?.addEventListener("click", () => openPalette());
  els.paletteClose?.addEventListener("click", () => closePalette());
  // Safari fallback for <dialog closedby="any"> light-dismiss on backdrop click.
  if (els.palette && !("closedBy" in HTMLDialogElement.prototype)) {
    let downOutside = false;
    const isOutside = (ev) => {
      const r = els.palette.getBoundingClientRect();
      return ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom;
    };
    els.palette.addEventListener("pointerdown", (ev) => {
      downOutside = els.palette.open && isOutside(ev);
    });
    els.palette.addEventListener("pointerup", (ev) => {
      if (downOutside && els.palette.open && isOutside(ev)) closePalette();
      downOutside = false;
    });
  }
  els.palette?.addEventListener("cancel", (e) => {
    e.preventDefault();
    closePalette({ restoreFocus: true });
  });
  els.search.addEventListener("input", () => {
    state.query = els.search.value;
    clearTimeout(ui.searchTimer);
    ui.searchTimer = setTimeout(() => runSearch({ focus: false }), 100);
  });
  els.search.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closePalette({ restoreFocus: true });
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      movePaletteCursor(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      activatePaletteItem();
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
      return;
    }
    const btn = e.target.closest?.("[data-pal-index]");
    if (!btn) return;
    activatePaletteItem(Number(btn.dataset.palIndex));
  });
  els.docFilter.addEventListener("change", () => {
    state.doc = els.docFilter.value;
    state.filter = idsPassingDocFilter(state.index, state.doc);
    draw();
    if (searchIsActive()) runSearch({ focus: false });
  });
  $("source-empty-clear")?.addEventListener("click", () => clearSourceFilter());
  els.outlineToggle?.addEventListener("click", toggleOutlineSidebar);
  els.outlineBackdrop?.addEventListener("click", () => closeOutlineDrawer({ restoreFocus: true }));
  $("outline-expand")?.addEventListener("click", expandAll);
  $("outline-collapse")?.addEventListener("click", collapseAll);
  els.overviewGrid?.addEventListener("click", onOverviewClick);
  els.outlineView?.addEventListener("click", onOutlineClick);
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
    if (e.key === "Escape") {
      if (els.palette?.open || isDiagramLightboxOpen()) return;
      if (isLinkPeekOpen()) {
        hideLinkPeek();
        return;
      }
      if (ui.inboxOpen) {
        closeInbox();
        return;
      }
      if (!els.modal.hidden) closeModal();
      else if (els.utilMenu && !els.utilMenu.hidden) {
        closeUtilMenu();
        els.utilToggle?.focus();
      } else if (state.drawerOpen) {
        closeOutlineDrawer({ restoreFocus: true });
      } else if (state.editing) {
        state.editing = false;
        renderPanel();
      } else if (state.zenMode && state.mode === "subject") {
        toggleZenMode(false);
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
    } else if (e.key.toLowerCase() === "z" && !e.metaKey && !e.ctrlKey && !e.altKey) {
      if (e.defaultPrevented || !panelKeysAllowed() || ui.inboxOpen || isDiagramLightboxOpen()) return;
      e.preventDefault();
      toggleZenMode();
    }
  });
}
