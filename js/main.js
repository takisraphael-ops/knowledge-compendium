import { DEFAULT_ITERATIONS, b64ToBytes, decryptJson, deriveKey } from "./crypto.js";
import { LEGACY_KEY_STORE, forgetKey, readSavedKey, saveKey } from "./keystore.js";
import { isUnder } from "./route.js";
import { ancestorIds, editCount, idsPassingDocFilter, orphanIds } from "./model.js";
import { initRevise, isReviseVisible, clearReviseSession, prepareToLeaveRevise } from "./revise.js";
import { THEME_KEY } from "./progress.js";
import { bindAbbrTooltips, setGlossaryOpener } from "./abbr.js";
import { renderGistSyncSection } from "./gist-sync.js";
import { wireOfflineStatus } from "./offline.js";
import { initGlossary, isGlossaryVisible, clearGlossarySession, glossarySlug } from "./glossary.js";
import { $, DATA_BASE, LOCK_FLAG, app, deferred, els, nodeButtons, state, store, ui } from "./state.js";
import { clamp, closeModal, cssEscape, downloadText, openModal, toast } from "./ui-kit.js";
import {
  branchInfo,
  buildTermLinker,
  cancelDeferredBuild,
  editedIds,
  ensureGlossaryBuilt,
  ensureSearchBuilt,
  normTermKey,
  paintDueBadge,
  rebuildBacklinks,
  rebuildDerived,
  refresh,
  refreshDueBadge,
  refreshDueNodes,
  scheduleDeferredBuild,
} from "./derived.js";
import {
  confirmDiscard,
  confirmImport,
  discardEdits,
  editsKey,
  exportEdits,
  loadEdits,
  openImport,
  persistEdits,
} from "./edits-overlay.js";
import {
  addSubtopic,
  commitNode,
  confirmDelete,
  deleteSelected,
  moveTo,
  newId,
  openMove,
  readList,
  renderMoveResults,
  saveForm,
} from "./editor.js";
import {
  closeDiagramLightbox,
  diagramHit,
  diagramSvg,
  isDiagramShown,
  lightboxFocusables,
  onDiagramClick,
  onDiagramLightboxClick,
  onDiagramLightboxKey,
  openDiagramLightbox,
} from "./diagram-lightbox.js";
import {
  captureReturnState,
  leaveGlossary,
  leaveRevise,
  onGlossaryClick,
  openGlossary,
  openRevise,
  openTopicFromGlossary,
  restorePanelUi,
} from "./glossary-view.js";
import {
  SEARCH_FILTERS,
  dropdownLimit,
  hideSearchDropdown,
  markCurrentHit,
  rebuildSearchIndex,
  refreshSearchIfActive,
  renderSearchDropdown,
  runSearch,
  searchAbbrExpansions,
  searchIsActive,
  snippetHtml,
  stepHit,
  visibleDropdownHits,
} from "./search-ui.js";
import {
  applyImportedPrefs,
  applySyncedBundle,
  askImportMode,
  currentProgressBundle,
  ensureGistSync,
  exportStudyProgress,
  gistWhenLabel,
  importStudyProgressFile,
  noteProgressTouched,
  onGistAction,
  onGistChange,
  openGistSyncDialog,
  paintGistSync,
  promptImportProgress,
} from "./progress-io.js";
import {
  closeInbox,
  copyInboxExport,
  discardPersonalNoteDraft,
  downloadInboxExport,
  flushPersonalNote,
  formatInboxWhen,
  inboxLinkHtml,
  inboxShortcut,
  inboxTitleMap,
  notePipHtml,
  onInboxClick,
  onInboxSubmit,
  onPersonalNoteInput,
  openInbox,
  paintInboxBadge,
  personalNoteHtml,
  renderInbox,
  savedNote,
  schedulePersonalNote,
} from "./personal-notes.js";
import {
  activeSourceLabel,
  clearSourceFilter,
  closeUtilMenu,
  fillDocFilter,
  onBreadcrumbClick,
  onSubjectSwitch,
  paintSearchHint,
  renderNav,
  setUtilMenu,
  syncSourceFilterNotice,
  updateHint,
} from "./nav.js";
import {
  continuePill,
  continueStripHtml,
  isBookmarked,
  liveStoredIds,
  mockStatusHtml,
  nodeHasRevisionCards,
  noteOpenedTopic,
  onOverviewClick,
  readStoredIds,
  rememberRecent,
  renderOverview,
  toggleBookmark,
  topicHasRevisionCards,
  writeStoredIds,
} from "./overview-view.js";
import {
  collapseAll,
  expandAll,
  expandSubtree,
  flushOutlineScroll,
  onOutlineClick,
  outlineRow,
  renderOutline,
  setViewMode,
  syncSurface,
  toggleExpanded,
  updateViewSwitch,
} from "./outline-view.js";
import {
  applyRoute,
  buildSubjects,
  clearSelection,
  currentRoute,
  normalizeHash,
  onAppLinkClick,
  openNode,
  openOverview,
  openSubject,
  sameAppUrl,
  select,
  subjectBySlug,
  subjectCountFor,
  topicCountLabel,
  writeRoute,
} from "./router.js";
import {
  applyCam,
  autoFoldAlongPath,
  branchColor,
  collapseExpandedSubtree,
  draw,
  drawEdges,
  drawNodes,
  edgePathClass,
  edgePoint,
  ensureVisible,
  fit,
  foldSiblingsOf,
  layoutRoot,
  measureOf,
  passes,
  pathKeepSet,
  relayoutForFonts,
  revealBranch,
  setAutoFold,
  showingMap,
  sidesForCurrentView,
  syncAutoFoldButtons,
  visibleKids,
  wireCamera,
  zoomAt,
} from "./map-view.js";
import {
  applyAbbrs,
  applyPanelWidth,
  backlinksHtml,
  clampPanelWidth,
  closeMoreMenu,
  defaultPanelWidth,
  fillFullNotes,
  initPanelWidth,
  initRailCollapsed,
  isDesktopPanel,
  isPhoneReader,
  isRailCollapsed,
  jumpBarHtml,
  markScrollableTables,
  moreMenuHtml,
  onPanelClick,
  pageRailFor,
  panelStudyActions,
  panelWidthBounds,
  readStoredPanelWidth,
  renderPanel,
  scheduleTableMark,
  sectionsOf,
  setRailCollapsed,
  syncPanelStickyHeight,
  syncPhoneReaderChrome,
  tableName,
  toggleMoreMenu,
  topicReadinessHtml,
  updateRailCurrent,
  wirePanelResize,
} from "./topic-panel.js";

function onModalClick(e) {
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

function isTypingTarget(el) {
  if (!el || el === document.body || el === document.documentElement) return false;
  const tag = el.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (el.isContentEditable) return true;
  return false;
}

function focusSearchFromShortcut(e) {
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

function treeKeysAllowed() {
  if (!state.index || els.app?.hidden) return false;
  if (state.mode !== "subject") return false;
  if (isReviseVisible() || isGlossaryVisible()) return false;
  if (!els.modal.hidden || state.editing) return false;
  const el = document.activeElement;
  if (el === els.panelResizer) return false;
  if (isTypingTarget(el)) return false;
  return true;
}

function panelKeysAllowed() {
  if (!state.index || els.app?.hidden) return false;
  if (state.mode !== "subject" && state.mode !== "overview") return false;
  if (isReviseVisible() || isGlossaryVisible()) return false;
  if (!els.modal.hidden || state.editing) return false;
  if (isTypingTarget(document.activeElement)) return false;
  return true;
}

function visibleTopicIds() {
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

function moveSelection(id, { push = false } = {}) {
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

function focusSelectedTopic(id) {
  if (state.viewMode === "outline") {
    els.outlineTree?.querySelector(`[data-ol-select="${cssEscape(id)}"]`)?.focus({ preventScroll: true });
    return;
  }
  nodeButtons.get(id)?.focus({ preventScroll: true });
}

function expandSelectedNode() {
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

function collapseSelectedNode() {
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

function onTreeArrow(key) {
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

function toggleReadingPanel() {
  if (state.selected) {
    clearSelection({ push: false });
    return;
  }
  const id = state.lastPanelId;
  if (id && state.index?.byId.has(id)) openNode(id, { push: false });
}

function wireChrome() {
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
  els.lockBtn.addEventListener("click", lock);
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

async function boot() {
  wireChrome();
  wireCamera();
  let index;
  try {
    const res = await fetch(new URL("index.json", DATA_BASE), { cache: "no-cache" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    index = await res.json();
  } catch (err) {
    els.gateStatus.textContent = "Could not load data/index.json. Serve this folder over HTTP (not as a file).";
    return;
  }
  try {
    const redirRes = await fetch(new URL("redirects.json", DATA_BASE), { cache: "no-cache" });
    state.redirects = redirRes.ok ? await redirRes.json() : {};
  } catch {
    state.redirects = {};
  }
  state.indexFile = index;
  state.saltB64 = index?.kdf?.salt || "";
  state.iterations = index?.kdf?.iterations || DEFAULT_ITERATIONS;
  if (index.demo) els.gateDemo.hidden = false;
  const locked = sessionStorage.getItem(LOCK_FLAG) === "1";
  const saved = await readSavedKey(kdfParams());
  if (saved && !locked) {
    els.gateStatus.textContent = "Unlocking saved key…";
    try {
      await openCompendium(saved);
      return;
    } catch (err) {
      console.error(err);
      if (!state.key) store.lock();
      els.gateStatus.textContent = "";
      els.gateError.textContent = unlockFailureMessage(err, { saved: true });
    }
  }
  if (saved) {
    els.savedRow.hidden = false;
    els.remember.checked = true;
  }
  els.passphrase.focus();
}

function kdfParams() {
  return { salt: state.saltB64, iterations: state.iterations };
}

/** Error with a `code` so the gate can say what actually went wrong. */
function unlockError(code, message, cause) {
  const err = new Error(message, cause ? { cause } : undefined);
  err.code = code;
  return err;
}

function unlockFailureMessage(err, { saved = false } = {}) {
  switch (err?.code) {
    case "decrypt":
      return saved ? "The saved key did not unlock these files." : "That passphrase did not unlock these notes.";
    case "network":
      return navigator.onLine === false
        ? "You appear to be offline, and these notes are not saved on this device yet."
        : "Could not download the notes. Check the connection and try again.";
    case "missing":
      return `A notes file is missing from the site (${err.message}). This is not a passphrase problem.`;
    case "format":
      return `A notes file is damaged or in an unexpected format (${err.message}). This is not a passphrase problem.`;
    default:
      return "The notes were decrypted but could not be opened. See the browser console for details.";
  }
}

/** Save or forget the unlock after a successful passphrase unlock. */
async function rememberChoice(key) {
  if (!els.remember.checked) {
    await forgetKey();
    return;
  }
  try {
    await saveKey({ key, ...kdfParams() });
    try { localStorage.removeItem(LEGACY_KEY_STORE); } catch { /* ignore */ }
  } catch (err) {
    console.error(err);
    toast("This browser could not remember the unlock. The passphrase will be asked for next time.");
  }
}

async function onPassphrase(event) {
  event.preventDefault();
  const passphrase = els.passphrase.value;
  if (!passphrase) return;
  els.gateError.textContent = "";
  els.gateStatus.textContent = "Deriving a key…";
  els.gateForm.querySelector("button[type=submit]").disabled = true;
  let key;
  try {
    // Non-extractable: the key can decrypt but its raw bytes can never be read back out.
    key = await deriveKey(passphrase, b64ToBytes(state.saltB64), state.iterations, false);
    els.gateStatus.textContent = "Decrypting notes…";
    await openCompendium(key);
  } catch (err) {
    console.error(err);
    if (!state.key) store.lock();
    els.gateError.textContent = unlockFailureMessage(err);
    els.gateStatus.textContent = "";
    return;
  } finally {
    const submit = els.gateForm.querySelector("button[type=submit]");
    if (submit) submit.disabled = false;
  }
  sessionStorage.removeItem(LOCK_FLAG);
  els.passphrase.value = "";
  await rememberChoice(key);
}

async function openCompendium(key) {
  const branches = state.indexFile.branches || [];
  let done = 0;
  els.gateStatus.textContent = `Decrypting 0 of ${branches.length}…`;
  const results = await Promise.all(branches.map(async (branch) => {
    let res;
    try {
      res = await fetch(new URL(branch.file, DATA_BASE), { cache: "no-cache" });
    } catch (err) {
      throw unlockError("network", branch.file, err);
    }
    if (!res.ok) throw unlockError("missing", `${branch.file}, HTTP ${res.status}`);
    let payload;
    try {
      payload = await res.json();
    } catch (err) {
      throw unlockError("format", branch.file, err);
    }
    let data;
    try {
      data = await decryptJson(key, payload, branch.id);
    } catch (err) {
      throw unlockError("decrypt", branch.file, err);
    }
    const list = Array.isArray(data) ? data : data?.nodes;
    if (!Array.isArray(list)) throw unlockError("format", `${branch.file} has no nodes`);
    done += 1;
    els.gateStatus.textContent = `Decrypting ${done} of ${branches.length}…`;
    return { branch, data, list };
  }));
  const nodes = [];
  for (const { branch, data, list } of results) {
    if (data && !Array.isArray(data) && data.sections && typeof data.sections === "object") {
      Object.assign(state.sections, data.sections);
    }
    for (const node of list) {
      nodes.push(node);
      if (node && node.id != null) state.nodeBranch.set(String(node.id), branch.id);
    }
  }
  const sealed = await store.unlock(key);
  state.key = key;
  state.baseNodes = nodes;
  if (sealed.unreadable.length) {
    toast("Personal notes or inbox saved on this device could not be unlocked with this passphrase. They were set aside, not deleted.");
  }
  await loadEdits();
  rebuildDerived();
  const root = state.index.byId.get(state.index.rootId);
  els.brand.textContent = root?.title || "Knowledge Compendium";
  document.title = root?.title || "Knowledge Compendium";
  els.gate.hidden = true;
  els.app.hidden = false;
  refreshDueBadge({ redrawOverview: false });
  paintGistSync();
  ensureGistSync().onUnlock().catch(() => {});
  wireOfflineStatus(els.offlineStatus, { notify: toast }).catch(() => {});
  if (!location.hash || location.hash === "#") {
    history.replaceState(null, "", "#/");
  }
  applyRoute({ fitMap: true });
  if (document.fonts) document.fonts.ready.then(relayoutForFonts);
}

function lock() {
  closeUtilMenu();
  flushPersonalNote();
  ui.gistSync?.clearMemoryToken();
  closeInbox({ focus: false });
  hideSearchDropdown();
  clearReviseSession();
  clearGlossarySession();
  store.lock();
  state.key = null;
  cancelDeferredBuild();
  deferred.glossary = false;
  deferred.search = false;
  state.searchIndex = null;
  state.dropdownHits = [];
  state.hits = [];
  state.searchFilter = "all";
  state.baseNodes = [];
  state.sections = {};
  state.index = null;
  state.selected = null;
  state.editing = false;
  state.expanded = new Set();
  state.positions = new Map();
  state.mode = "overview";
  state.slug = null;
  state.focusId = null;
  state.subjects = [];
  state.nodeBranch = new Map();
  state.backlinks = new Map();
  state.viewSides = new Map();
  nodeButtons.clear();
  els.nodes.innerHTML = "";
  els.edges.innerHTML = "";
  sessionStorage.setItem(LOCK_FLAG, "1");
  els.app.hidden = true;
  els.gate.hidden = false;
  if (els.gistStatus) els.gistStatus.hidden = true;
  els.gateStatus.textContent = "";
  els.gateError.textContent = "";
  els.savedRow.hidden = true;
  readSavedKey(kdfParams()).then((saved) => { els.savedRow.hidden = !saved; }, () => {});
  els.passphrase.value = "";
  els.passphrase.focus();
}

els.gateForm.addEventListener("submit", onPassphrase);
els.continueBtn.addEventListener("click", async () => {
  const saved = await readSavedKey(kdfParams());
  if (!saved) {
    els.savedRow.hidden = true;
    return;
  }
  els.gateError.textContent = "";
  els.gateStatus.textContent = "Unlocking saved key…";
  try {
    sessionStorage.removeItem(LOCK_FLAG);
    await openCompendium(saved);
  } catch (err) {
    console.error(err);
    if (!state.key) store.lock();
    els.gateError.textContent = unlockFailureMessage(err, { saved: true });
    els.gateStatus.textContent = "";
  }
});
els.forgetBtn.addEventListener("click", async () => {
  await forgetKey();
  els.savedRow.hidden = true;
  els.remember.checked = false;
  toast("Saved unlock removed");
});

Object.assign(app, {
  SEARCH_FILTERS,
  activeSourceLabel,
  addSubtopic,
  applyAbbrs,
  applyCam,
  applyImportedPrefs,
  applyPanelWidth,
  applyRoute,
  applySyncedBundle,
  applyTheme,
  askImportMode,
  autoFoldAlongPath,
  backlinksHtml,
  branchColor,
  branchInfo,
  buildSubjects,
  buildTermLinker,
  cancelDeferredBuild,
  captureReturnState,
  clamp,
  clampPanelWidth,
  clearSelection,
  clearSourceFilter,
  closeDiagramLightbox,
  closeInbox,
  closeModal,
  closeMoreMenu,
  closeUtilMenu,
  collapseAll,
  collapseExpandedSubtree,
  commitNode,
  confirmDelete,
  confirmDiscard,
  confirmImport,
  continuePill,
  continueStripHtml,
  copyInboxExport,
  cssEscape,
  currentProgressBundle,
  currentRoute,
  defaultPanelWidth,
  deleteSelected,
  diagramHit,
  diagramSvg,
  discardEdits,
  discardPersonalNoteDraft,
  downloadInboxExport,
  downloadText,
  draw,
  drawEdges,
  drawNodes,
  dropdownLimit,
  edgePathClass,
  edgePoint,
  editedIds,
  editsKey,
  ensureGistSync,
  ensureGlossaryBuilt,
  ensureSearchBuilt,
  ensureVisible,
  expandAll,
  expandSubtree,
  exportEdits,
  exportStudyProgress,
  fillDocFilter,
  fillFullNotes,
  fit,
  flushOutlineScroll,
  flushPersonalNote,
  foldSiblingsOf,
  formatInboxWhen,
  gistWhenLabel,
  hideSearchDropdown,
  importStudyProgressFile,
  inboxLinkHtml,
  inboxShortcut,
  inboxTitleMap,
  initPanelWidth,
  initRailCollapsed,
  isBookmarked,
  isDesktopPanel,
  isDiagramShown,
  isPhoneReader,
  isRailCollapsed,
  isTypingTarget,
  jumpBarHtml,
  layoutRoot,
  leaveGlossary,
  leaveRevise,
  lightboxFocusables,
  liveStoredIds,
  loadEdits,
  markCurrentHit,
  markScrollableTables,
  measureOf,
  mockStatusHtml,
  moreMenuHtml,
  moveTo,
  newId,
  nodeHasRevisionCards,
  normTermKey,
  normalizeHash,
  noteOpenedTopic,
  notePipHtml,
  noteProgressTouched,
  onAppLinkClick,
  onBreadcrumbClick,
  onDiagramClick,
  onDiagramLightboxClick,
  onDiagramLightboxKey,
  onGistAction,
  onGistChange,
  onGlossaryClick,
  onInboxClick,
  onInboxSubmit,
  onOutlineClick,
  onOverviewClick,
  onPanelClick,
  onPersonalNoteInput,
  onSubjectSwitch,
  openDiagramLightbox,
  openGistSyncDialog,
  openGlossary,
  openImport,
  openInbox,
  openModal,
  openMove,
  openNode,
  openOverview,
  openRevise,
  openSubject,
  openTopicFromGlossary,
  outlineRow,
  pageRailFor,
  paintDueBadge,
  paintGistSync,
  paintInboxBadge,
  paintSearchHint,
  panelStudyActions,
  panelWidthBounds,
  passes,
  pathKeepSet,
  persistEdits,
  personalNoteHtml,
  promptImportProgress,
  readList,
  readStoredIds,
  readStoredPanelWidth,
  rebuildBacklinks,
  rebuildDerived,
  rebuildSearchIndex,
  refresh,
  refreshDueBadge,
  refreshDueNodes,
  refreshSearchIfActive,
  relayoutForFonts,
  rememberRecent,
  renderInbox,
  renderMoveResults,
  renderNav,
  renderOutline,
  renderOverview,
  renderPanel,
  renderSearchDropdown,
  restorePanelUi,
  revealBranch,
  runSearch,
  sameAppUrl,
  saveForm,
  savedNote,
  scheduleDeferredBuild,
  schedulePersonalNote,
  scheduleTableMark,
  searchAbbrExpansions,
  searchIsActive,
  sectionsOf,
  select,
  setAutoFold,
  setRailCollapsed,
  setUtilMenu,
  setViewMode,
  showingMap,
  sidesForCurrentView,
  snippetHtml,
  stepHit,
  subjectBySlug,
  subjectCountFor,
  syncAutoFoldButtons,
  syncPanelStickyHeight,
  syncPhoneReaderChrome,
  syncSourceFilterNotice,
  syncSurface,
  tableName,
  toast,
  toggleBookmark,
  toggleExpanded,
  toggleMoreMenu,
  topicCountLabel,
  topicHasRevisionCards,
  topicReadinessHtml,
  updateHint,
  updateRailCurrent,
  updateViewSwitch,
  visibleDropdownHits,
  visibleKids,
  wireCamera,
  wirePanelResize,
  writeRoute,
  writeStoredIds,
  zoomAt,
});

boot();

function preferredTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "dark" || saved === "light") return saved;
  } catch { /* ignore */ }
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
function applyTheme(mode) {
  const dark = mode === "dark";
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  if (els.themeBtn) {
    els.themeBtn.textContent = dark ? "Light" : "Dark";
    els.themeBtn.setAttribute("aria-pressed", String(dark));
  }
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    meta.setAttribute("content", dark ? "#14191f" : "#f3f1ec");
  }
}
applyTheme(preferredTheme());
paintSearchHint();
els.themeBtn?.addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  try { localStorage.setItem(THEME_KEY, next); } catch { /* ignore */ }
  applyTheme(next);
});
window.matchMedia?.("(prefers-color-scheme: dark)").addEventListener?.("change", (e) => {
  try { if (localStorage.getItem(THEME_KEY)) return; } catch { /* ignore */ }
  applyTheme(e.matches ? "dark" : "light");
});

if (typeof MutationObserver === "function") {
  new MutationObserver(scheduleTableMark).observe(document.body, { childList: true, subtree: true });
}
window.addEventListener("resize", scheduleTableMark);

if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}
