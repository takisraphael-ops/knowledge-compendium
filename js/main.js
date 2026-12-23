import { DEFAULT_ITERATIONS, b64ToBytes, decryptJson, deriveKey } from "./crypto.js";
import { LEGACY_KEY_STORE, forgetKey, readSavedKey, saveKey } from "./keystore.js";
import { clearReviseSession } from "./revise.js";
import { THEME_KEY } from "./progress.js";
import { wireOfflineStatus } from "./offline.js";
import { clearGlossarySession } from "./glossary.js";
import { DATA_BASE, LOCK_FLAG, app, deferred, els, nodeButtons, state, store, ui } from "./state.js";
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
import {
  collapseSelectedNode,
  expandSelectedNode,
  focusSearchFromShortcut,
  focusSelectedTopic,
  isTypingTarget,
  moveSelection,
  onModalClick,
  onTreeArrow,
  panelKeysAllowed,
  toggleReadingPanel,
  treeKeysAllowed,
  visibleTopicIds,
  wireChrome,
} from "./chrome.js";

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
  collapseSelectedNode,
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
  expandSelectedNode,
  expandSubtree,
  exportEdits,
  exportStudyProgress,
  fillDocFilter,
  fillFullNotes,
  fit,
  flushOutlineScroll,
  flushPersonalNote,
  focusSearchFromShortcut,
  focusSelectedTopic,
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
  lock,
  markCurrentHit,
  markScrollableTables,
  measureOf,
  mockStatusHtml,
  moreMenuHtml,
  moveSelection,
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
  onModalClick,
  onOutlineClick,
  onOverviewClick,
  onPanelClick,
  onPersonalNoteInput,
  onSubjectSwitch,
  onTreeArrow,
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
  panelKeysAllowed,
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
  toggleReadingPanel,
  topicCountLabel,
  topicHasRevisionCards,
  topicReadinessHtml,
  treeKeysAllowed,
  updateHint,
  updateRailCurrent,
  updateViewSwitch,
  visibleDropdownHits,
  visibleKids,
  visibleTopicIds,
  wireCamera,
  wireChrome,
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
