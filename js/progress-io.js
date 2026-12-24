// Study progress export/import dialog and GitHub Gist sync wiring.

import { refreshDueBadge } from "./derived.js";
import { createGistSyncController, renderGistSyncSection } from "./gist-sync.js";
import {
  collectProgress,
  encryptProgress,
  isEncryptedEnvelope,
  mergeProgress,
  readProgressPayload,
  writeProgress,
} from "./progress.js";
import {
  adoptExternalProgress,
  applyImportedExamVersion,
  currentExamVersion,
  getReviseStore,
  reloadReviseFromStorage,
} from "./revise.js";
import { writeRecallMode } from "./reader-content.js";
import { applyTextSize, writeTextSize } from "./reader-polish.js";
import { rebuildSearchIndex } from "./search-ui.js";
import { app, els, state, store, ui } from "./state.js";
import { closeModal, downloadText, openModal, toast } from "./ui-kit.js";

export function currentProgressBundle() {
  const theme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  return collectProgress(store, { srs: getReviseStore(), theme, examVersion: currentExamVersion() });
}

export async function exportStudyProgress({ plain = false } = {}) {
  const bundle = currentProgressBundle();
  const day = new Date().toISOString().slice(0, 10);
  els.editsMenu.hidden = true;
  if (!plain) {
    if (!state.key) {
      toast("Unlock the compendium before exporting encrypted progress.");
      return;
    }
    try {
      const envelope = await encryptProgress(state.key, bundle);
      downloadText(`kc-progress-${day}.kc-progress.enc.json`, JSON.stringify(envelope, null, 2));
      toast("Encrypted progress downloaded. It opens with this compendium’s passphrase.");
    } catch (err) {
      console.error(err);
      toast("Could not encrypt the progress file.");
    }
    return;
  }
  downloadText(`kc-progress-${day}.json`, JSON.stringify(bundle, null, 2));
  toast("Plain progress JSON downloaded. Anyone with the file can read it.");
}

export function promptImportProgress() {
  els.editsMenu.hidden = true;
  els.progressFile?.click();
}

export function applyImportedPrefs(prefs) {
  if (!prefs) return;
  if (prefs.theme === "dark" || prefs.theme === "light") app.applyTheme(prefs.theme);
  if (prefs.examVersion === "701" || prefs.examVersion === "801") applyImportedExamVersion(prefs.examVersion);
  if (prefs.lensId === "sy0-801" || prefs.lensId === "sy0-701" || prefs.lensId === "cs0-003") {
    app.syncActiveLens?.(prefs.lensId);
  }
  if (typeof prefs.recallMode === "boolean") {
    state.recallMode = prefs.recallMode;
    state.recallRevealedId = null;
    try { writeRecallMode(localStorage, prefs.recallMode); } catch { /* ignore */ }
  }
  if (prefs.textSize === "compact" || prefs.textSize === "default" || prefs.textSize === "large") {
    try { writeTextSize(localStorage, prefs.textSize); } catch { /* ignore */ }
    applyTextSize(prefs.textSize, document, els.textSizeBtn);
  }
  if (!state.index || state.mode === "revise" || state.mode === "glossary") return;
  app.syncSurface();
}

/** One dialog for Replace / Merge / Cancel. Resolves "replace", "merge", or null. */
export function askImportMode() {
  return new Promise((resolve) => {
    const back = document.activeElement;
    openModal(`
      <h2 id="import-mode-title">Import study progress</h2>
      <p id="import-mode-desc"><strong>Merge</strong> keeps what is on this device and adds the file: the more-reviewed card is kept, mock history, bookmarks and recent topics are combined, each personal note and inbox capture keeps the newest edit, and each PBQ keeps its higher score.</p>
      <p><strong>Replace</strong> swaps the study progress on this device for the file.</p>
      <div class="row-actions">
        <button type="button" data-import-mode="cancel">Cancel</button>
        <button type="button" data-import-mode="replace" class="danger">Replace</button>
        <button type="button" data-import-mode="merge" class="solid">Merge</button>
      </div>`);
    const card = els.modal.querySelector(".modal-card");
    card.setAttribute("aria-labelledby", "import-mode-title");
    card.setAttribute("aria-describedby", "import-mode-desc");
    let done = false;
    const finish = (choice) => {
      if (done) return;
      done = true;
      els.modal.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKey, true);
      closeModal();
      if (back && typeof back.focus === "function" && document.contains(back)) back.focus();
      resolve(choice === "replace" || choice === "merge" ? choice : null);
    };
    const onClick = (e) => {
      const btn = e.target.closest?.("[data-import-mode]");
      if (btn || e.target === els.modal) {
        e.stopPropagation();
        finish(btn ? btn.dataset.importMode : "cancel");
      }
    };
    const onKey = (e) => {
      if (els.modal.hidden) return finish("cancel");
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        finish("cancel");
        return;
      }
      if (e.key !== "Tab") return;
      const items = [...card.querySelectorAll("button")];
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !card.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !card.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    els.modal.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKey, true);
    card.querySelector('[data-import-mode="merge"]')?.focus();
  });
}

export async function importStudyProgressFile(file) {
  if (!file) return;
  let text;
  try {
    text = await file.text();
  } catch {
    toast("That file could not be read.");
    return;
  }
  let preview;
  try {
    preview = JSON.parse(text);
  } catch {
    toast("That file could not be imported. It is not valid JSON.");
    return;
  }
  if (isEncryptedEnvelope(preview) && !state.key) {
    toast("Unlock the compendium before importing an encrypted progress file.");
    return;
  }
  const mode = await askImportMode();
  if (!mode) return;
  const replace = mode === "replace";
  try {
    if (replace) app.discardPersonalNoteDraft();
    else app.flushPersonalNote();
    const incoming = await readProgressPayload(text, state.key);
    const merged = mergeProgress(currentProgressBundle(), incoming, { replace });
    writeProgress(store, merged);
    applyImportedPrefs(merged.prefs);
    reloadReviseFromStorage();
    rebuildSearchIndex();
    refreshDueBadge();
    app.paintInboxBadge();
    if (ui.inboxOpen) app.renderInbox();
    if (state.index) app.renderPanel();
    toast(replace ? "Study progress replaced from the file." : "Study progress merged from the file.");
    noteProgressTouched();
  } catch (err) {
    console.error(err);
    if (err?.code === "decrypt") {
      toast("Could not decrypt that progress file. It needs the same passphrase that unlocked this compendium.");
    } else if (err?.code === "locked") {
      toast("Unlock the compendium before importing an encrypted progress file.");
    } else {
      toast("That file could not be imported. It is not a valid progress file.");
    }
  }
}

export function noteProgressTouched() {
  ui.gistSync?.scheduleAutoSync();
}

export function ensureGistSync() {
  if (ui.gistSync) return ui.gistSync;
  ui.gistSync = createGistSyncController({
    storage: store,
    getKey: () => state.key,
    collect: () => {
      app.flushPersonalNote({ touch: false });
      return currentProgressBundle();
    },
    applyBundle: (bundle) => applySyncedBundle(bundle),
    onStatus: () => paintGistSync(),
  });
  return ui.gistSync;
}

export function applySyncedBundle(bundle) {
  writeProgress(store, bundle);
  applyImportedPrefs(bundle.prefs);
  adoptExternalProgress();
  rebuildSearchIndex();
  refreshDueBadge();
  app.paintInboxBadge();
  if (ui.inboxOpen) app.renderInbox();
  if (state.index && state.selected) app.renderPanel();
}

export function paintGistSync() {
  const view = ensureGistSync().view();
  const btn = els.gistStatus;
  if (btn) {
    const show = view.connected && !els.app?.hidden;
    btn.hidden = !show;
    btn.classList.toggle("is-busy", view.phase === "syncing");
    btn.classList.toggle("is-err", view.phase === "error");
    btn.classList.toggle("is-ok", view.phase !== "syncing" && view.phase !== "error");
    if (view.phase === "syncing") {
      btn.textContent = "Syncing…";
      btn.setAttribute("aria-label", "Cloud sync in progress");
    } else if (view.phase === "error") {
      btn.textContent = "Sync error";
      btn.setAttribute("aria-label", "Cloud sync error. Open cloud sync.");
    } else {
      btn.textContent = "Synced";
      btn.setAttribute("aria-label", "Cloud sync. Sync now.");
    }
  }
  for (const root of document.querySelectorAll("[data-gist-root]")) {
    const msg = root.querySelector(".gist-msg");
    if (msg) {
      msg.textContent = view.message || "";
      msg.classList.toggle("is-err", view.phase === "error");
      msg.classList.toggle("is-ok", view.phase === "synced");
    }
    const when = root.querySelector(".gist-when");
    if (when) when.textContent = gistWhenLabel(view.lastSyncAt);
    const idInput = root.querySelector(".gist-id");
    if (idInput && document.activeElement !== idInput && view.gistId && !idInput.value) idInput.value = view.gistId;
    const busy = view.phase === "syncing";
    root.querySelector("[data-gist=connect]")?.toggleAttribute("disabled", busy);
    root.querySelector("[data-gist=sync]")?.toggleAttribute("disabled", !view.connected || busy);
    root.querySelector("[data-gist=copy]")?.toggleAttribute("disabled", !view.gistId);
    root.querySelector("[data-gist=disconnect]")?.toggleAttribute("disabled", !view.connected || busy);
    const token = root.querySelector(".gist-token");
    const auto = root.querySelector("[data-gist=auto]");
    if (token) token.disabled = busy;
    if (idInput) idInput.disabled = busy;
    if (auto) {
      auto.disabled = busy;
      if (document.activeElement !== auto) auto.checked = view.autoSync;
    }
  }
}

export function gistWhenLabel(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  try {
    return `Last sync ${d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}`;
  } catch {
    return `Last sync ${String(iso).slice(0, 16).replace("T", " ")}`;
  }
}

export function openGistSyncDialog() {
  els.editsMenu.hidden = true;
  app.closeUtilMenu();
  const view = ensureGistSync().view();
  openModal(`<h2>Cloud sync</h2>${renderGistSyncSection(view, { heading: false })}<div class="row-actions"><button type="button" data-act="modal-close">Close</button></div>`);
}

export async function onGistAction(target) {
  const btn = target.closest?.("[data-gist]");
  if (!btn || btn.disabled) return;
  const root = btn.closest("[data-gist-root]");
  if (!root) return;
  const act = btn.dataset.gist;
  const sync = ensureGistSync();
  if (act === "connect") {
    const token = root.querySelector(".gist-token")?.value || "";
    const gistId = root.querySelector(".gist-id")?.value || "";
    const result = await sync.connect({ token, gistId });
    if (result?.ok) {
      const field = root.querySelector(".gist-token");
      if (field) field.value = "";
    }
    paintGistSync();
    return;
  }
  if (act === "sync") {
    await sync.syncNow();
    paintGistSync();
    return;
  }
  if (act === "copy") {
    const id = sync.view().gistId;
    if (!id) return;
    try {
      await navigator.clipboard.writeText(id);
      toast("Gist id copied");
    } catch {
      toast(id);
    }
    return;
  }
  if (act === "disconnect") {
    sync.disconnect();
    for (const field of document.querySelectorAll(".gist-id, .gist-token")) field.value = "";
    paintGistSync();
  }
}

export function onGistChange(e) {
  const input = e.target;
  if (!input?.matches?.("[data-gist=auto]")) return;
  ensureGistSync().setAutoSync(input.checked);
}
