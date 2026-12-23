// Topic edit form, add/delete subtopic, and move-topic modal handlers.

import { refresh } from "./derived.js";
import { persistEdits } from "./edits-overlay.js";
import { ancestorIds, diffNode, normalizeNode, subtreeIds, wouldCycle } from "./model.js";
import { escapeHtml } from "./notes.js";
import { $, app, state } from "./state.js";
import { closeModal, openModal, toast } from "./ui-kit.js";

export function readList(value) {
  return value.split(",").map((s) => s.trim()).filter(Boolean);
}

export function saveForm() {
  const id = state.selected;
  const node = state.index.byId.get(id);
  if (!node) return;
  const next = {
    ...node,
    title: $("f-title").value.trim() || "Untitled",
    summary: $("f-summary").value.trim(),
    text: $("f-text").value,
    tidy: $("f-tidy") ? $("f-tidy").value : node.tidy || "",
    expanded: $("f-expanded") ? $("f-expanded").value : node.expanded || "",
    docs: readList($("f-docs").value),
    tags: readList($("f-tags").value),
  };
  if ($("f-keypoints")) {
    const pts = $("f-keypoints").value.split("\n").map((s) => s.replace(/^[-*•–]\s+/, "").trim()).filter(Boolean);
    next.keyPoints = pts;
    if (node.keyPointsFromOwner && pts.length) next.keyPointsFromOwner = true;
  }
  commitNode(next);
  state.editing = false;
  toast("Saved on this device");
  refresh();
}

export function commitNode(next) {
  const added = state.edits.added.find((n) => n.id === next.id);
  if (added || !state.baseById.has(next.id)) {
    const full = normalizeNode(next);
    state.edits.added = state.edits.added.filter((n) => n.id !== next.id);
    state.edits.added.push(full);
    delete state.edits.changed[next.id];
  } else {
    const patch = diffNode(state.baseById.get(next.id), next);
    if (Object.keys(patch).length) state.edits.changed[next.id] = patch;
    else delete state.edits.changed[next.id];
  }
  persistEdits();
}

export function addSubtopic() {
  const parentId = state.selected;
  if (!parentId) return;
  const id = newId();
  const node = normalizeNode({
    id,
    title: "New topic",
    parentId,
    summary: "",
    text: "",
    docs: [],
    tags: [],
  });
  state.edits.added.push(node);
  persistEdits();
  state.expanded.add(parentId);
  state.selected = id;
  state.editing = true;
  state.depthOpen = false;
  toast("Subtopic added on this device");
  refresh();
  const title = $("f-title");
  if (title) {
    title.focus();
    title.select();
  }
}

export function newId() {
  const bytes = new Uint8Array(5);
  crypto.getRandomValues(bytes);
  return `e${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export function deleteSelected() {
  const id = state.selected;
  if (!id || id === state.index.rootId) return;
  const count = subtreeIds(state.index, id).length;
  openModal(`
    <h2>Delete topic</h2>
    <p>Delete <strong>${escapeHtml(state.index.byId.get(id).title)}</strong>${count > 1 ? ` and ${count - 1} subtopic${count > 2 ? "s" : ""}` : ""}? This stays in the edit layer until you merge it into the master notes.</p>
    <div class="row-actions">
      <button type="button" data-act="modal-close">Cancel</button>
      <button type="button" class="danger solid" data-act="confirm-delete">Delete</button>
    </div>`);
}

export function confirmDelete() {
  const id = state.selected;
  const drop = new Set(subtreeIds(state.index, id));
  state.edits.added = state.edits.added.filter((n) => !drop.has(n.id));
  for (const dead of drop) delete state.edits.changed[dead];
  for (const dead of drop) {
    if (state.baseById.has(dead) && !state.edits.deleted.includes(dead)) state.edits.deleted.push(dead);
  }
  persistEdits();
  state.selected = state.index.byId.get(id)?.parentId || state.index.rootId;
  state.editing = false;
  closeModal();
  toast("Deleted on this device");
  refresh();
}

export function openMove() {
  const id = state.selected;
  openModal(`
    <h2>Move “${escapeHtml(state.index.byId.get(id).title)}”</h2>
    <input id="move-q" placeholder="Search for the new parent" autocomplete="off">
    <div id="move-results" class="move-results"></div>
    <div class="row-actions"><button type="button" data-act="modal-close">Cancel</button></div>`);
  const input = $("move-q");
  input.addEventListener("input", () => renderMoveResults(input.value));
  renderMoveResults("");
  input.focus();
}

export function renderMoveResults(query) {
  const box = $("move-results");
  if (!box) return;
  const id = state.selected;
  const banned = new Set(subtreeIds(state.index, id));
  const q = query.trim().toLowerCase();
  const rows = [];
  for (const nid of state.index.order) {
    if (banned.has(nid)) continue;
    const node = state.index.byId.get(nid);
    if (q && !node.title.toLowerCase().includes(q)) continue;
    const trail = [...ancestorIds(state.index, nid)].reverse().map((a) => state.index.byId.get(a).title).join(" / ");
    rows.push(`<button type="button" data-act="move-to" data-id="${escapeHtml(nid)}"><strong>${escapeHtml(node.title)}</strong><span>${escapeHtml(trail)}</span></button>`);
    if (rows.length >= 40) break;
  }
  box.innerHTML = rows.join("") || `<p class="muted">No topics match.</p>`;
}

export function moveTo(parentId) {
  const id = state.selected;
  if (wouldCycle(state.index, id, parentId)) {
    toast("That would put the topic inside itself");
    return;
  }
  const node = { ...state.index.byId.get(id), parentId };
  commitNode(node);
  closeModal();
  toast("Moved on this device");
  state.outlineScrollTo = id;
  refresh();
}
