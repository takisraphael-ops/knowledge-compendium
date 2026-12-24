// Per-topic personal note drafts/autosave and quick-capture inbox overlay.

import { escapeHtml } from "./notes.js";
import { noteProgressTouched } from "./progress-io.js";
import {
  addInboxItem,
  cleanId,
  inboxToJson,
  inboxToMarkdown,
  loadInbox,
  loadNotes,
  openInboxCount,
  removeInboxItem,
  updateInboxItem,
  upsertNote,
} from "./progress.js";
import { hideSearchDropdown, refreshSearchIfActive } from "./search-ui.js";
import { patchSearchNote } from "./search.js";
import { $, app, els, NOTE_SAVE_MS, state, store, ui } from "./state.js";
import { downloadText, toast } from "./ui-kit.js";

export function schedulePersonalNote(id, text) {
  ui.noteDraft = { id, text };
  const status = $("my-notes-status");
  if (status) status.textContent = "";
  const section = $("panel-my-notes");
  if (section) section.classList.toggle("is-empty", !String(text || "").trim());
  patchSearchNote(state.searchIndex, id, text, Date.now());
  clearTimeout(ui.noteTimer);
  ui.noteTimer = setTimeout(() => flushPersonalNote(), NOTE_SAVE_MS);
  refreshSearchIfActive();
}

export function flushPersonalNote({ touch = true } = {}) {
  clearTimeout(ui.noteTimer);
  ui.noteTimer = 0;
  if (!ui.noteDraft) return;
  const { id, text } = ui.noteDraft;
  try {
    const saved = upsertNote(store, id, text);
    const rec = saved[cleanId(id)];
    patchSearchNote(state.searchIndex, id, rec?.text || "", rec?.updatedAt || 0);
    refreshSearchIfActive();
  } catch {
    const kept = savedNote(id);
    patchSearchNote(state.searchIndex, id, kept?.text || "", kept?.updatedAt || 0);
    refreshSearchIfActive();
    if (state.selected === id) {
      const status = $("my-notes-status");
      if (status) status.textContent = "Not saved";
    }
    return;
  }
  ui.noteDraft = null;
  if (touch) noteProgressTouched();
  if (state.mode === "subject" && els.outlineTree) {
    els.outlineTree.dataset.key = "";
    app.renderOutline?.();
  }
  if (state.selected !== id) return;
  const status = $("my-notes-status");
  if (status) status.textContent = "Saved";
  const pip = $("note-pip");
  if (pip) pip.hidden = !String(text || "").trim();
}

export function discardPersonalNoteDraft() {
  ui.noteDraft = null;
  clearTimeout(ui.noteTimer);
  ui.noteTimer = 0;
}

/** Append a takeaway line to a topic's encrypted personal note and refresh UI/sidebar filters. */
export function appendPersonalNote(id, line) {
  const nodeId = cleanId(id);
  const addition = String(line || "").trim();
  if (!nodeId || !addition) return false;
  if (ui.noteDraft?.id === nodeId) flushPersonalNote({ touch: false });
  const existing = String(savedNote(nodeId)?.text || "").trim();
  const next = existing ? `${existing}\n\n${addition}` : addition;
  try {
    const saved = upsertNote(store, nodeId, next);
    const rec = saved[nodeId];
    patchSearchNote(state.searchIndex, nodeId, rec?.text || "", rec?.updatedAt || Date.now());
    refreshSearchIfActive();
  } catch {
    return false;
  }
  noteProgressTouched();
  if (els.outlineTree) els.outlineTree.dataset.key = "";
  if (els.outlineFilters) els.outlineFilters.dataset.key = "";
  if (state.mode === "subject") app.renderOutline?.();
  if (state.selected === nodeId) {
    const area = $("my-notes-text");
    if (area) area.value = next;
    const section = $("panel-my-notes");
    if (section) section.classList.remove("is-empty");
    const status = $("my-notes-status");
    if (status) status.textContent = "Saved";
    const pip = $("note-pip");
    if (pip) pip.hidden = false;
  }
  return true;
}

export function onPersonalNoteInput(e) {
  if (e.target?.id !== "my-notes-text") return;
  const id = state.selected;
  if (!id) return;
  schedulePersonalNote(id, e.target.value);
}

export function savedNote(id) {
  return loadNotes(store)[cleanId(id)] || null;
}

export function notePipHtml(id) {
  const has = Boolean(savedNote(id)?.text?.trim());
  return `<span class="note-pip" id="note-pip"${has ? "" : " hidden"} title="You have a note on this topic">Note</span>`;
}

export function personalNoteHtml(id) {
  const text = savedNote(id)?.text || "";
  const empty = text.trim() ? "" : " is-empty";
  return `<section class="my-notes${empty}" id="panel-my-notes">
    <div class="my-notes-bar">
      <label class="my-notes-label" for="my-notes-text">My notes</label>
      <span class="my-notes-status" id="my-notes-status" aria-live="polite"></span>
    </div>
    <textarea id="my-notes-text" rows="3" placeholder="Explain this in your own words, or log a mock-exam trap…">${escapeHtml(text)}</textarea>
  </section>`;
}

export function paintInboxBadge() {
  const badge = els.inboxCount;
  const btn = els.inboxBtn;
  if (!badge || !btn) return;
  let n = 0;
  try { n = openInboxCount(loadInbox(store)); } catch { n = 0; }
  if (n > 0) {
    badge.hidden = false;
    badge.textContent = n > 99 ? "99+" : String(n);
    btn.setAttribute("aria-label", `Inbox, ${n} open`);
  } else {
    badge.hidden = true;
    badge.textContent = "";
    btn.setAttribute("aria-label", "Inbox");
  }
}

export function formatInboxWhen(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return "";
  try {
    return new Date(n).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

export function inboxTitleMap() {
  const titles = {};
  for (const item of loadInbox(store)) {
    if (!item.linkedNodeId) continue;
    titles[item.linkedNodeId] = state.index?.byId.get(item.linkedNodeId)?.title || item.linkedNodeId;
  }
  return titles;
}

export function inboxLinkHtml(id) {
  if (!id) return "";
  const node = state.index?.byId.get(id);
  if (!node) return `<span class="inbox-topic missing">${escapeHtml(id)}</span>`;
  return `<button type="button" class="inbox-topic" data-inbox="open" data-node="${escapeHtml(id)}">${escapeHtml(node.title || id)}</button>`;
}

export function renderInbox() {
  const root = els.inbox;
  if (!root) return;
  const items = loadInbox(store).filter((item) => Boolean(item.archived) === ui.inboxShowArchived);
  const selected = state.selected && state.index?.byId.get(state.selected);
  const linkRow = selected
    ? `<label class="check inbox-link"><input type="checkbox" id="inbox-link" data-node-id="${escapeHtml(selected.id)}" checked> Tag with “${escapeHtml(selected.title || selected.id)}”</label>`
    : "";
  const rows = items.map((item) => {
    const when = formatInboxWhen(item.updatedAt || item.createdAt);
    const editing = ui.inboxEditingId === item.id;
    const body = editing
      ? `<textarea class="inbox-edit" rows="3">${escapeHtml(item.text)}</textarea>`
      : `<p class="inbox-item-text">${escapeHtml(item.text)}</p>`;
    const actions = editing
      ? `<button type="button" class="solid" data-inbox="save">Save</button><button type="button" data-inbox="cancel">Cancel</button>`
      : `<button type="button" data-inbox="edit">Edit</button><button type="button" data-inbox="archive">${item.archived ? "Restore" : "Archive"}</button><button type="button" class="danger" data-inbox="delete">Delete</button>`;
    return `<li class="inbox-item" data-id="${escapeHtml(item.id)}">${body}<div class="inbox-item-meta">${inboxLinkHtml(item.linkedNodeId)}${when ? `<time datetime="${escapeHtml(new Date(item.updatedAt || item.createdAt || 0).toISOString())}">${escapeHtml(when)}</time>` : ""}</div><div class="inbox-item-actions">${actions}</div></li>`;
  }).join("");
  const empty = rows
    ? ""
    : `<p class="inbox-empty">${ui.inboxShowArchived ? "No archived captures." : "Nothing in the inbox yet."}</p>`;
  root.innerHTML = `<div class="inbox-backdrop" data-inbox="close"></div>
    <aside class="inbox-panel" role="dialog" aria-modal="true" aria-labelledby="inbox-title">
      <header class="inbox-head">
        <div>
          <h2 id="inbox-title">Quick capture</h2>
          <p class="inbox-hint">Jot a thought. Press n to open this inbox.</p>
        </div>
        <button type="button" class="icon-btn inbox-close" data-inbox="close" aria-label="Close inbox">×</button>
      </header>
      <form class="inbox-form" id="inbox-form">
        <textarea id="inbox-text" class="inbox-text" rows="3" placeholder="A thought or a concept…" autocomplete="off"></textarea>
        ${linkRow}
        <div class="inbox-actions"><button type="submit" class="solid">Save</button></div>
      </form>
      <div class="inbox-toolbar">
        <button type="button" class="sr-pill${ui.inboxShowArchived ? " on" : ""}" data-inbox="archived" aria-pressed="${ui.inboxShowArchived ? "true" : "false"}">Show archived</button>
        <div class="inbox-export" role="group" aria-label="Copy / Export inbox">
          <span class="inbox-export-label">Copy / Export inbox</span>
          <button type="button" data-inbox="copy">Markdown</button>
          <button type="button" data-inbox="download">JSON</button>
        </div>
      </div>
      <ul class="inbox-list">${rows}</ul>
      ${empty}
    </aside>`;
}

export function openInbox() {
  if (!els.inbox || els.app?.hidden) return;
  hideSearchDropdown();
  ui.inboxOpen = true;
  ui.inboxShowArchived = false;
  ui.inboxEditingId = null;
  renderInbox();
  els.inbox.hidden = false;
  els.inboxBtn?.setAttribute("aria-expanded", "true");
  document.body.classList.add("inbox-open");
  $("inbox-text")?.focus();
}

export function closeInbox({ focus = true } = {}) {
  ui.inboxOpen = false;
  ui.inboxEditingId = null;
  if (els.inbox) {
    els.inbox.hidden = true;
    els.inbox.innerHTML = "";
  }
  document.body.classList.remove("inbox-open");
  els.inboxBtn?.setAttribute("aria-expanded", "false");
  if (focus) els.inboxBtn?.focus();
}

export function inboxShortcut(e) {
  if (e.key !== "n" || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat) return false;
  if (els.app?.hidden || ui.inboxOpen || !els.modal?.hidden) return false;
  if (app.isTypingTarget(document.activeElement)) return false;
  e.preventDefault();
  openInbox();
  return true;
}

export async function copyInboxExport() {
  const md = inboxToMarkdown(loadInbox(store), inboxTitleMap());
  const day = new Date().toISOString().slice(0, 10);
  try {
    await navigator.clipboard.writeText(md);
    toast("Inbox copied as Markdown.");
  } catch {
    downloadText(`kc-inbox-${day}.md`, md, "text/markdown;charset=utf-8");
    toast("Markdown downloaded.");
  }
}

export function downloadInboxExport() {
  const day = new Date().toISOString().slice(0, 10);
  downloadText(`kc-inbox-${day}.json`, inboxToJson(loadInbox(store)));
  toast("Inbox JSON downloaded.");
}

export function onInboxSubmit(e) {
  e.preventDefault();
  const text = $("inbox-text")?.value || "";
  const link = $("inbox-link");
  const linkedNodeId = link?.checked ? link.dataset.nodeId : "";
  let saved;
  try {
    saved = addInboxItem(store, { text, linkedNodeId: linkedNodeId || undefined });
  } catch {
    toast("Could not save that capture.");
    return;
  }
  const trimmed = text.trim();
  if (!trimmed) {
    toast("Write a thought first.");
    return;
  }
  if (!saved.length || saved.every((item) => item.text !== trimmed && item.text !== trimmed.slice(0, 8000).trim())) {
    toast("Could not save that capture.");
    return;
  }
  paintInboxBadge();
  ui.inboxShowArchived = false;
  ui.inboxEditingId = null;
  renderInbox();
    toast("Saved to the inbox.");
  noteProgressTouched();
  $("inbox-text")?.focus();
}

export function onInboxClick(e) {
  const btn = e.target.closest("[data-inbox]");
  if (!btn || !els.inbox?.contains(btn)) return;
  const act = btn.dataset.inbox;
  if (act === "close") {
    closeInbox();
    return;
  }
  if (act === "archived") {
    ui.inboxShowArchived = !ui.inboxShowArchived;
    ui.inboxEditingId = null;
    renderInbox();
    return;
  }
  if (act === "copy") {
    copyInboxExport();
    return;
  }
  if (act === "download") {
    downloadInboxExport();
    return;
  }
  const item = btn.closest(".inbox-item");
  const id = item?.dataset.id || "";
  if (act === "open") {
    const nodeId = btn.dataset.node;
    closeInbox({ focus: false });
    if (nodeId) app.openNode(nodeId, { push: true });
    return;
  }
  if (!id) return;
  if (act === "edit") {
    ui.inboxEditingId = id;
    renderInbox();
    item && els.inbox.querySelector(`.inbox-item[data-id="${CSS.escape(id)}"] textarea`)?.focus();
    return;
  }
  if (act === "cancel") {
    ui.inboxEditingId = null;
    renderInbox();
    return;
  }
  if (act === "save") {
    const text = item.querySelector("textarea")?.value || "";
    if (!text.trim()) {
      toast("Write something to save the edit.");
      return;
    }
    try { updateInboxItem(store, id, { text }); } catch {
      toast("Could not save that edit.");
      return;
    }
    ui.inboxEditingId = null;
    paintInboxBadge();
    noteProgressTouched();
    renderInbox();
    return;
  }
  if (act === "archive") {
    const current = loadInbox(store).find((row) => row.id === id);
    try { updateInboxItem(store, id, { archived: !current?.archived }); } catch {
      toast("Could not update that capture.");
      return;
    }
    ui.inboxEditingId = null;
    paintInboxBadge();
    noteProgressTouched();
    renderInbox();
    return;
  }
  if (act === "delete") {
    if (!window.confirm("Delete this capture?")) return;
    try { removeInboxItem(store, id); } catch {
      toast("Could not delete that capture.");
      return;
    }
    if (ui.inboxEditingId === id) ui.inboxEditingId = null;
    paintInboxBadge();
    noteProgressTouched();
    renderInbox();
  }
}
