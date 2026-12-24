import { forgetKey, readSavedKey } from "./keystore.js";
import { THEME_KEY } from "./progress.js";
import { applyTheme, preferredTheme } from "./theme.js";
import { LOCK_FLAG, app, els, state, store } from "./state.js";
import { clamp, closeModal, cssEscape, downloadText, openModal, toast } from "./ui-kit.js";
import {
  branchColor, branchInfo, buildTermLinker, cancelDeferredBuild, editedIds, ensureGlossaryBuilt,
  ensureSearchBuilt, normTermKey, paintDueBadge, prefetchExamSidecars, rebuildBacklinks,
  rebuildDerived, refresh, refreshDueBadge, refreshDueNodes, scheduleDeferredBuild, syncActiveLens,
} from "./derived.js";
import {
  confirmDiscard, confirmImport, discardEdits, editsKey, exportEdits, loadEdits, openImport,
  persistEdits,
} from "./edits-overlay.js";
import {
  addSubtopic, commitNode, confirmDelete, deleteSelected, moveTo, newId, openMove, readList,
  renderMoveResults, saveForm,
} from "./editor.js";
import {
  closeDiagramLightbox, diagramHit, diagramSvg, isDiagramShown, lightboxFocusables,
  onDiagramClick, onDiagramLightboxClick, onDiagramLightboxKey, openDiagramLightbox,
} from "./diagram-lightbox.js";
import {
  captureReturnState, leaveGlossary, leaveRevise, onGlossaryClick, openGlossary, openRevise,
  openTopicFromGlossary, restorePanelUi,
} from "./glossary-view.js";
import {
  SEARCH_FILTERS, activatePaletteItem, closePalette, dropdownLimit, hideSearchDropdown,
  markCurrentHit, movePaletteCursor, openPalette, rebuildSearchIndex, refreshPaletteIfOpen,
  refreshSearchIfActive, renderSearchDropdown, runSearch, searchAbbrExpansions, searchIsActive,
  snippetHtml, stepHit, visibleDropdownHits,
} from "./search-ui.js";
import {
  applyImportedPrefs, applySyncedBundle, askImportMode, currentProgressBundle, ensureGistSync,
  exportStudyProgress, gistWhenLabel, importStudyProgressFile, noteProgressTouched, onGistAction,
  onGistChange, openGistSyncDialog, paintGistSync, promptImportProgress,
} from "./progress-io.js";
import {
  appendPersonalNote, closeInbox, copyInboxExport, discardPersonalNoteDraft, downloadInboxExport, flushPersonalNote,
  formatInboxWhen, inboxLinkHtml, inboxShortcut, inboxTitleMap, notePipHtml, onInboxClick,
  onInboxSubmit, onPersonalNoteInput, openInbox, paintInboxBadge, personalNoteHtml, renderInbox,
  savedNote, schedulePersonalNote,
} from "./personal-notes.js";
import {
  activeSourceLabel, clearSourceFilter, closeUtilMenu, fillDocFilter, onBreadcrumbClick,
  onSubjectSwitch, paintSearchHint, renderNav, setUtilMenu, syncSourceFilterNotice,
} from "./nav.js";
import {
  continuePill, continueStripHtml, isBookmarked, liveStoredIds, mockStatusHtml,
  nodeHasRevisionCards, noteOpenedTopic, onOverviewClick, readStoredIds, rememberRecent,
  renderOverview, studyStatusStripHtml, sy0801ReadinessSummary, toggleBookmark,
  topicHasRevisionCards, writeStoredIds,
} from "./overview-view.js";
import {
  closeOutlineDrawer, collapseAll, draw, effectiveOutlineFilter, expandAll, expandSubtree,
  flushOutlineScroll, isMobileViewport, layoutRoot, notedIdSet, onOutlineClick, openOutlineDrawer,
  outlineRow, passes, prevNextTopics, renderOutline, renderOutlineFilters, subjectHasSy0801,
  syncOutlineDrawerA11y, syncSurface, toggleExpanded, toggleOutlineSidebar, visibleKids,
  wireOutlineDrawer,
} from "./outline-view.js";
import {
  applyRoute, buildSubjects, clearSelection, currentRoute, normalizeHash, onAppLinkClick,
  openNode, openOverview, openSubject, sameAppUrl, select, subjectBySlug, subjectCountFor,
  topicCountLabel, writeRoute,
} from "./router.js";
import {
  applyAbbrs, backlinksHtml, closeMoreMenu, collectPageHeadings, disconnectRailObserver,
  fillFullNotes, initRailCollapsed, isRailCollapsed, jumpBarHtml, markScrollableTables,
  moreMenuHtml, onPanelClick, pageRailFor, panelStudyActions, rebuildPageRail, renderPanel,
  scheduleTableMark, sectionsOf, setRailCollapsed, setRailCurrentId, setupRailScrollSpy,
  syncPanelStickyHeight, syncPracticeToggle, tableName, toggleMoreMenu, topicPagerHtml,
  topicReadinessHtml, updateRailCurrent,
} from "./topic-panel.js";
import {
  collapseSelectedNode, expandSelectedNode, focusSearchFromShortcut, focusSelectedTopic,
  isTypingTarget, moveSelection, onModalClick, onTreeArrow, panelKeysAllowed, toggleReadingPanel,
  treeKeysAllowed, visibleTopicIds, wireChrome,
} from "./chrome.js";
import {
  boot, kdfParams, lock, onPassphrase, openCompendium, rememberChoice, unlockError,
  unlockFailureMessage,
} from "./unlock.js";
import { applyTextSize, readTextSize } from "./reader-polish.js";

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
  SEARCH_FILTERS, activatePaletteItem, activeSourceLabel, addSubtopic, appendPersonalNote, applyAbbrs,
  applyImportedPrefs, applyRoute, applySyncedBundle, applyTheme, askImportMode, backlinksHtml,
  boot, branchColor, branchInfo, buildSubjects, buildTermLinker, cancelDeferredBuild,
  captureReturnState, clamp, clearSelection, clearSourceFilter, closeDiagramLightbox, closeInbox,
  closeModal, closeMoreMenu, closeOutlineDrawer, closePalette, closeUtilMenu, collapseAll,
  collapseSelectedNode, collectPageHeadings, commitNode, confirmDelete, confirmDiscard,
  confirmImport, continuePill, continueStripHtml, copyInboxExport, cssEscape, currentProgressBundle,
  currentRoute, deleteSelected, diagramHit, diagramSvg, discardEdits, discardPersonalNoteDraft,
  disconnectRailObserver, downloadInboxExport, downloadText, draw, dropdownLimit, editedIds,
  editsKey, effectiveOutlineFilter, ensureGistSync, ensureGlossaryBuilt, ensureSearchBuilt,
  expandAll, expandSelectedNode, expandSubtree, exportEdits, exportStudyProgress, fillDocFilter,
  fillFullNotes, flushOutlineScroll, flushPersonalNote, focusSearchFromShortcut, focusSelectedTopic,
  formatInboxWhen, gistWhenLabel, hideSearchDropdown, importStudyProgressFile, inboxLinkHtml,
  inboxShortcut, inboxTitleMap, initRailCollapsed, isBookmarked, isDiagramShown, isMobileViewport,
  isRailCollapsed, isTypingTarget, jumpBarHtml, kdfParams, layoutRoot, leaveGlossary, leaveRevise,
  lightboxFocusables, liveStoredIds, loadEdits, lock, markCurrentHit, markScrollableTables,
  mockStatusHtml, moreMenuHtml, movePaletteCursor, moveSelection, moveTo, newId,
  nodeHasRevisionCards, normTermKey, normalizeHash, noteOpenedTopic, notePipHtml,
  noteProgressTouched, notedIdSet, onAppLinkClick, onBreadcrumbClick, onDiagramClick,
  onDiagramLightboxClick, onDiagramLightboxKey, onGistAction, onGistChange, onGlossaryClick,
  onInboxClick, onInboxSubmit, onModalClick, onOutlineClick, onOverviewClick, onPanelClick,
  onPassphrase, onPersonalNoteInput, onSubjectSwitch, onTreeArrow, openCompendium,
  openDiagramLightbox, openGistSyncDialog, openGlossary, openImport, openInbox, openModal, openMove,
  openNode, openOutlineDrawer, openOverview, openPalette, openRevise, openSubject,
  openTopicFromGlossary, outlineRow, pageRailFor, paintDueBadge, paintGistSync, paintInboxBadge,
  paintSearchHint, panelKeysAllowed, panelStudyActions, passes, persistEdits, personalNoteHtml,
  prefetchExamSidecars, prevNextTopics, promptImportProgress, readList, readStoredIds,
  rebuildBacklinks, rebuildDerived, rebuildPageRail, rebuildSearchIndex, refresh, refreshDueBadge,
  refreshDueNodes, refreshPaletteIfOpen, refreshSearchIfActive, rememberChoice, rememberRecent,
  renderInbox, renderMoveResults, renderNav, renderOutline, renderOutlineFilters, renderOverview,
  renderPanel, renderSearchDropdown, restorePanelUi, runSearch, sameAppUrl, saveForm, savedNote,
  scheduleDeferredBuild, schedulePersonalNote, scheduleTableMark, searchAbbrExpansions,
  searchIsActive, sectionsOf, select, setRailCollapsed, setRailCurrentId, setUtilMenu,
  setupRailScrollSpy, snippetHtml, stepHit, studyStatusStripHtml, subjectBySlug, subjectCountFor,
  subjectHasSy0801, sy0801ReadinessSummary, syncActiveLens, syncOutlineDrawerA11y, syncPanelStickyHeight,
  syncPracticeToggle, syncSourceFilterNotice, syncSurface, tableName, toast, toggleBookmark,
  toggleExpanded, toggleMoreMenu, toggleOutlineSidebar, toggleReadingPanel, topicCountLabel,
  topicHasRevisionCards, topicPagerHtml, topicReadinessHtml, treeKeysAllowed, unlockError,
  unlockFailureMessage, updateRailCurrent, visibleDropdownHits, visibleKids, visibleTopicIds,
  wireChrome, wireOutlineDrawer, writeRoute, writeStoredIds,
});

boot();

applyTheme(preferredTheme());
applyTextSize(readTextSize(localStorage), document, els.textSizeBtn);
paintSearchHint();
els.themeBtn?.addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  try { localStorage.setItem(THEME_KEY, next); } catch { /* ignore */ }
  applyTheme(next);
});

if (typeof MutationObserver === "function" && els.panel) {
  new MutationObserver(scheduleTableMark).observe(els.panel, { childList: true, subtree: true });
}
window.addEventListener("resize", scheduleTableMark);

if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}
