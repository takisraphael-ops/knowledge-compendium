// Local encrypted edit overlay persistence, import, export, and discard.

import { decryptUtf8, EDITS_AAD, encryptUtf8 } from "./crypto.js";
import { refresh } from "./derived.js";
import { editCount, emptyEdits, normalizeEdits } from "./model.js";
import { $, els, state } from "./state.js";
import { closeModal, openModal, toast } from "./ui-kit.js";

export function persistEdits() {
  if (!state.key) return;
  if (state.editsUnreadable) {
    toast("Older edits on this device could not be unlocked. Discard them before saving new ones.");
    return;
  }
  const run = async () => {
    if (editCount(state.edits) === 0) {
      localStorage.removeItem(editsKey());
      return;
    }
    const payload = await encryptUtf8(state.key, JSON.stringify(state.edits), EDITS_AAD);
    localStorage.setItem(editsKey(), JSON.stringify(payload));
  };
  run().catch((err) => {
    console.error(err);
    toast("Could not save edits on this device");
  });
}

export function editsKey() {
  return `kc-edits-v1:${state.saltB64.slice(0, 12)}`;
}

export async function loadEdits() {
  const raw = localStorage.getItem(editsKey());
  state.edits = emptyEdits();
  if (!raw) return;
  try {
    const payload = JSON.parse(raw);
    const text = await decryptUtf8(state.key, payload, EDITS_AAD);
    state.edits = normalizeEdits(JSON.parse(text));
  } catch {
    toast("Edits saved on this device could not be unlocked and were left as they are");
    state.editsUnreadable = raw;
  }
}

export function exportEdits() {
  const body = {
    v: 1,
    exportedAt: new Date().toISOString(),
    added: state.edits.added,
    changed: state.edits.changed,
    deleted: state.edits.deleted,
  };
  const json = JSON.stringify(body, null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const a = document.createElement("a");
  const stamp = new Date().toISOString().slice(0, 10);
  a.href = URL.createObjectURL(blob);
  a.download = `compendium-edits-${stamp}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  navigator.clipboard?.writeText(json).then(
    () => toast("Edits downloaded and copied. The file is plaintext."),
    () => toast("Edits downloaded. Clipboard was not available.")
  );
  els.editsMenu.hidden = true;
}

export function openImport() {
  els.editsMenu.hidden = true;
  openModal(`
    <h2>Import edits</h2>
    <p class="muted">Replaces the edit layer on this device. The file never leaves the browser.</p>
    <input id="import-file" type="file" accept="application/json,.json">
    <textarea id="import-text" rows="8" placeholder="Or paste the exported JSON"></textarea>
    <div class="row-actions">
      <button type="button" data-act="modal-close">Cancel</button>
      <button type="button" class="solid" data-act="confirm-import">Import</button>
    </div>`);
  $("import-file").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    $("import-text").value = await file.text();
  });
}

export function confirmImport() {
  const text = $("import-text")?.value?.trim();
  if (!text) {
    toast("Paste an edits file first");
    return;
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    toast("That is not JSON");
    return;
  }
  if (!parsed || typeof parsed !== "object" || (!parsed.added && !parsed.changed && !parsed.deleted)) {
    toast("That file does not look like exported edits");
    return;
  }
  state.edits = normalizeEdits(parsed);
  state.editsUnreadable = null;
  persistEdits();
  closeModal();
  toast("Edits imported");
  refresh();
}

export function discardEdits() {
  els.editsMenu.hidden = true;
  openModal(`
    <h2>Discard edits</h2>
    <p>Remove every edit stored on this device? Topics you have not merged go back to the encrypted notes.</p>
    <div class="row-actions">
      <button type="button" data-act="modal-close">Cancel</button>
      <button type="button" class="danger solid" data-act="confirm-discard">Discard</button>
    </div>`);
}

export async function confirmDiscard() {
  state.edits = emptyEdits();
  state.editsUnreadable = null;
  localStorage.removeItem(editsKey());
  closeModal();
  toast("Edits discarded");
  refresh();
}
