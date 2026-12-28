// Passphrase gate, branch loading/decryption, remembered unlock, and lock flow.

import { clearAbbrIndex } from "./abbr.js";
import { wireChrome } from "./chrome.js";
import { b64ToBytes, decryptJson, DEFAULT_ITERATIONS, deriveKey } from "./crypto.js";
import { cancelDeferredBuild, prefetchExamSidecars, rebuildDerived, refreshDueBadge } from "./derived.js";
import { closeDiagramLightbox } from "./diagram-lightbox.js";
import { loadEdits } from "./edits-overlay.js";
import { clearGlossarySession } from "./glossary.js";
import { forgetKey, LEGACY_KEY_STORE, readSavedKey, saveKey } from "./keystore.js";
import { emptyEdits } from "./model.js";
import { closeUtilMenu } from "./nav.js";
import { setTermLinker } from "./notes-markup.js";
import { wireOfflineStatus } from "./offline.js";
import { wireOutlineDrawer } from "./outline-view.js";
import { closeInbox, discardPersonalNoteDraft, flushPersonalNote } from "./personal-notes.js";
import { ensureGistSync, paintGistSync } from "./progress-io.js";
import { clearReviseSession } from "./revise.js";
import { applyRoute } from "./router.js";
import { clearSearchSession } from "./search-ui.js";
import { cardScopeCache, DATA_BASE, deferred, els, LOCK_FLAG, state, store, ui } from "./state.js";
import { closeModal, toast } from "./ui-kit.js";

export async function boot() {
  wireChrome();
  wireOutlineDrawer();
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

export function kdfParams() {
  return { salt: state.saltB64, iterations: state.iterations };
}

/** Error with a `code` so the gate can say what actually went wrong. */
export function unlockError(code, message, cause) {
  const err = new Error(message, cause ? { cause } : undefined);
  err.code = code;
  return err;
}

export function unlockFailureMessage(err, { saved = false } = {}) {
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
export async function rememberChoice(key) {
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

export async function onPassphrase(event) {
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
    if (err?.code !== "decrypt") console.error(err);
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

export async function openCompendium(key) {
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
  applyRoute();
  prefetchExamSidecars();
}

export function lock() {
  closeUtilMenu();
  flushPersonalNote();
  discardPersonalNoteDraft();
  ui.gistSync?.clearMemoryToken();
  closeInbox({ focus: false });
  closeModal();
  closeDiagramLightbox();
  clearSearchSession();
  clearReviseSession();
  clearGlossarySession();
  clearAbbrIndex();
  setTermLinker(null);
  store.lock();
  state.key = null;
  ui.railObserver?.disconnect?.();
  ui.railObserver = null;
  clearTimeout(ui.tableMarkTimer);
  ui.tableMarkTimer = 0;
  cancelDeferredBuild();
  deferred.glossary = false;
  deferred.search = false;
  cardScopeCache.clear();
  state.baseNodes = [];
  state.baseById = new Map();
  state.edits = emptyEdits();
  state.sections = {};
  state.index = null;
  state.selected = null;
  state.lastPanelId = null;
  state.editing = false;
  state.recallRevealedId = null;
  state.glossaryReturn = null;
  state.reviseReturn = null;
  state.expanded = new Set();
  state.mode = "overview";
  state.slug = null;
  state.focusId = null;
  state.outlineFilter = "all";
  state.lensPack = null;
  state.pbqPack = null;
  state.mcqPack = null;
  state.sy0801NodeIds = new Set();
  state.activeLensId = "";
  state.activeLensNodeIds = new Set();
  state.subjects = [];
  state.nodeBranch = new Map();
  state.backlinks = new Map();
  app.hideLinkPeek?.();
  state.drawerOpen = false;
  if (els.panel) {
    els.panel.innerHTML = "";
    els.panel.hidden = true;
  }
  if (els.overviewGrid) {
    els.overviewGrid.innerHTML = "";
    els.overviewGrid.dataset.key = "";
    els.overviewGrid.hidden = true;
  }
  if (els.editsMenu) {
    els.editsMenu.innerHTML = "";
    els.editsMenu.hidden = true;
  }
  if (els.breadcrumb) els.breadcrumb.replaceChildren();
  if (els.subjectSwitch) {
    els.subjectSwitch.innerHTML = "";
    els.subjectSwitch.dataset.html = "";
  }
  if (els.docFilter) els.docFilter.innerHTML = "";
  if (els.brand) els.brand.textContent = "Knowledge Compendium";
  document.title = "Knowledge Compendium";
  if (els.outlineTree) {
    els.outlineTree.innerHTML = "";
    els.outlineTree.dataset.key = "";
  }
  if (els.outlineFilters) {
    els.outlineFilters.innerHTML = "";
    els.outlineFilters.dataset.key = "";
  }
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
