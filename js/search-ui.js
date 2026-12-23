// Global search bar, instant dropdown, filters, and hit stepping.

import { resolveAbbr } from "./abbr.js";
import { ensureSearchBuilt, refreshDueNodes } from "./derived.js";
import { ancestorIds } from "./model.js";
import { escapeHtml, highlightTitle } from "./notes.js";
import { BOOKMARKS_KEY, loadNotes } from "./progress.js";
import { subjectOfNode } from "./route.js";
import { createSearchIndex, searchTopics } from "./search.js";
import { app, deferred, els, nodeButtons, state, store, ui } from "./state.js";

export function searchIsActive() {
  return state.query.trim().length >= 2 || state.searchFilter !== "all";
}

export function rebuildSearchIndex() {
  deferred.search = false;
  if (!state.index) {
    state.searchIndex = null;
    state.dueNodeIds = new Set();
    return;
  }
  let notes = {};
  try { notes = { ...loadNotes(store) }; } catch { notes = {}; }
  if (ui.noteDraft?.id) {
    const text = String(ui.noteDraft.text || "");
    if (text.trim()) notes[ui.noteDraft.id] = { text, updatedAt: notes[ui.noteDraft.id]?.updatedAt || Date.now() };
    else delete notes[ui.noteDraft.id];
  }
  state.searchIndex = createSearchIndex(state.index, notes);
  refreshDueNodes();
}

export function refreshSearchIfActive() {
  if (!searchIsActive()) return;
  clearTimeout(ui.searchTimer);
  ui.searchTimer = setTimeout(() => runSearch({ focus: false }), 140);
}

export function runSearch(options = {}) {
  if (!state.index) {
    state.dropdownHits = [];
    state.hits = [];
    state.hitAncestors = new Set();
    renderSearchDropdown();
    return;
  }
  ensureSearchBuilt();
  const raw = state.query.trim();
  const results = state.searchIndex
    ? searchTopics(state.searchIndex, {
      query: raw,
      filter: state.searchFilter,
      bookmarks: app.readStoredIds(BOOKMARKS_KEY),
      dueIds: state.dueNodeIds,
      docKeep: state.filter,
      expandAbbr: searchAbbrExpansions,
    })
    : [];
  state.dropdownHits = results;
  const textSearch = raw.length >= 2;
  state.hits = textSearch ? results.map((hit) => hit.id) : [];
  state.hitAncestors = new Set();
  if (textSearch && state.index) {
    for (const id of state.hits) {
      for (const a of ancestorIds(state.index, id)) {
        state.expanded.add(a);
        state.hitAncestors.add(a);
      }
    }
  }
  state.hitCursor = 0;
  const n = state.hits.length;
  els.matchLabel.textContent = !textSearch ? "" : n ? `1 / ${n}` : "No matches";
  if (n && options.focus !== false) {
    app.openNode(state.hits[0], { push: true });
    if (state.cam.k < 0.72) {
      state.cam.k = 0.72;
      app.applyCam();
    }
    markCurrentHit();
  } else {
    app.draw();
  }
  renderSearchDropdown();
}

/** Spelled-out forms of an acronym query, e.g. "mfa" → "multifactor authentication". */
export function searchAbbrExpansions(raw) {
  let ex = "";
  try { ex = resolveAbbr(raw.toUpperCase(), "") || resolveAbbr(raw, ""); } catch { ex = ""; }
  return ex ? ex.split(" · ").map((t) => t.trim()).filter(Boolean) : [];
}

export function markCurrentHit() {
  const id = state.hits[state.hitCursor];
  if (!id) return;
  els.matchLabel.textContent = `${state.hitCursor + 1} / ${state.hits.length}`;
  for (const btn of nodeButtons.values()) btn.classList.toggle("current", btn.dataset.id === id);
  app.ensureVisible(id);
}

export function hideSearchDropdown() {
  if (els.searchResults) els.searchResults.hidden = true;
  els.search?.setAttribute("aria-expanded", "false");
}

export function dropdownLimit() {
  return state.query.trim().length >= 2 ? 12 : 40;
}

export function visibleDropdownHits() {
  return (state.dropdownHits || []).slice(0, dropdownLimit());
}

export const SEARCH_FILTERS = [
  { id: "all", label: "All" },
  { id: "note", label: "Has note" },
  { id: "bookmark", label: "Bookmarked" },
  { id: "due", label: "Due" },
];

export function snippetHtml(snippet) {
  if (!snippet) return "";
  return `<span class="sr-snip">${escapeHtml(snippet.before)}<mark class="sr-mark">${escapeHtml(snippet.match)}</mark>${escapeHtml(snippet.after)}</span>`;
}

export function renderSearchDropdown() {
  const box = els.searchResults;
  if (!box) return;
  const q = state.query.trim();
  const filters = SEARCH_FILTERS.map((item) => {
    const on = state.searchFilter === item.id;
    return `<button type="button" class="sr-pill${on ? " on" : ""}" data-sr-filter="${item.id}" aria-pressed="${on ? "true" : "false"}">${item.label}</button>`;
  }).join("");
  const limit = dropdownLimit();
  const hits = state.dropdownHits || [];
  const slice = hits.slice(0, limit);
  const rows = slice.map((hit, i) => {
    const node = state.index?.byId.get(hit.id);
    if (!node) return "";
    const sub = subjectOfNode(state.index, state.subjects, hit.id);
    const subject = sub ? `<span class="sr-badge">${escapeHtml(sub.title)}</span>` : "";
    const mine = hit.noteMatch ? `<span class="sr-badge sr-note">My note</span>` : "";
    const sum = (node.summary || "").trim();
    const snip = hit.snippet
      ? snippetHtml(hit.snippet)
      : sum
        ? `<span class="sr-snip">${escapeHtml(sum.slice(0, 110))}${sum.length > 110 ? "…" : ""}</span>`
        : "";
    const active = i === state.hitCursor;
    return `<button type="button" class="sr-item${active ? " active" : ""}" role="option" aria-selected="${active ? "true" : "false"}" data-sr-index="${i}" data-sr-id="${escapeHtml(hit.id)}"><span class="sr-top"><span class="sr-title">${highlightTitle(node.title, hit.alt || q)}</span><span class="sr-badges">${mine}${subject}</span></span>${snip}</button>`;
  }).join("");
  const more = hits.length > limit
    ? `<div class="sr-more">${hits.length - limit} more${q.length >= 2 ? " — use ‹ / › to step through all matches" : ""}</div>`
    : "";
  const empty = rows
    ? ""
    : `<p class="sr-empty">${q.length >= 2 ? "No matches" : state.searchFilter === "all" ? "Type at least 2 letters, or choose a filter." : "Nothing in this filter."}</p>`;
  const alts = q.length >= 2 ? hits.alternatives || [] : [];
  const altNote = alts.length
    ? `<p class="sr-alt">${hits.some((h) => !h.alt) ? "Also showing" : "No exact match. Showing"} ${alts.map((a) => `<b>${escapeHtml(a.query)}</b>`).join(", ")}</p>`
    : "";
  box.innerHTML = `<div class="sr-filters" role="group" aria-label="Filter topics">${filters}</div>${altNote}<div class="sr-list" role="listbox" aria-label="Search results">${rows}</div>${empty}${more}`;
  const open = document.activeElement === els.search;
  box.hidden = !open;
  els.search?.setAttribute("aria-expanded", open ? "true" : "false");
}

export function stepHit(dir) {
  if (!state.hits.length) return;
  state.hitCursor = (state.hitCursor + dir + state.hits.length) % state.hits.length;
  const id = state.hits[state.hitCursor];
  app.select(id, { toggle: false });
  markCurrentHit();
  renderSearchDropdown();
}
