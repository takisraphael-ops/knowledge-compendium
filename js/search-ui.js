// Global Command Palette modal search across Topics, PBQs, SY0-801 Objectives, and Glossary.

import { resolveAbbr } from "./abbr.js";
import { ensureGlossaryBuilt, ensureSearchBuilt, refreshDueNodes } from "./derived.js";
import { openGlossary, openRevise } from "./glossary-view.js";
import { listGlossaryEntries } from "./glossary.js";
import { escapeHtml, highlightTitle } from "./notes.js";
import { queryPalette } from "./palette-search.js";
import { BOOKMARKS_KEY, loadNotes } from "./progress.js";
import { subjectOfNode } from "./route.js";
import { createSearchIndex, searchTopics } from "./search.js";
import { app, deferred, els, state, store, ui } from "./state.js";

export const SEARCH_FILTERS = [
  { id: "all", label: "All" },
  { id: "note", label: "Has note" },
  { id: "bookmark", label: "Bookmarked" },
  { id: "due", label: "Due" },
];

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
  if (!els.palette?.open && !searchIsActive()) return;
  clearTimeout(ui.searchTimer);
  ui.searchTimer = setTimeout(() => runSearch({ focus: false }), 120);
}

export function refreshPaletteIfOpen() {
  if (!els.palette?.open) return;
  runSearch({ focus: false });
}

let lastFocusBeforePalette = null;

export function openPalette() {
  if (!els.palette || !els.search || !state.index) return;
  if (!els.palette.open && typeof document !== "undefined") {
    lastFocusBeforePalette = document.activeElement;
  }
  app.closeUtilMenu?.();
  if (ui.inboxOpen) app.closeInbox?.({ focus: false });
  ensureSearchBuilt();
  ensureGlossaryBuilt();
  if (!els.palette.open) {
    if (typeof els.palette.showModal === "function") els.palette.showModal();
    else els.palette.setAttribute("open", "");
  }
  els.search.value = state.query;
  els.search.focus();
  els.search.select();
  runSearch({ focus: false });
}

export function closePalette({ restoreFocus = true } = {}) {
  const dialog = els.palette;
  const target = lastFocusBeforePalette;
  lastFocusBeforePalette = null;
  if (!dialog) return;
  els.search?.setAttribute("aria-expanded", "false");
  els.search?.removeAttribute("aria-activedescendant");
  if (dialog.open) {
    if (typeof dialog.close === "function") dialog.close();
    else dialog.removeAttribute("open");
  }
  if (restoreFocus && target && typeof target.focus === "function" && typeof document !== "undefined" && document.contains(target) && !els.app?.hidden) {
    target.focus({ preventScroll: true });
  }
}

export function hideSearchDropdown() {
  closePalette({ restoreFocus: false });
}

export function clearSearchSession() {
  clearTimeout(ui.searchTimer);
  ui.searchTimer = 0;
  closePalette({ restoreFocus: false });
  state.query = "";
  state.searchIndex = null;
  state.searchFilter = "all";
  state.dropdownHits = [];
  state.paletteFlat = [];
  state.paletteCursor = 0;
  state.hits = [];
  state.hitCursor = 0;
  state.hitAncestors = new Set();
  if (els.search) els.search.value = "";
  if (els.searchResults) els.searchResults.innerHTML = "";
  if (els.matchLabel) els.matchLabel.textContent = "";
}

export function dropdownLimit() {
  return state.query.trim().length >= 2 ? 12 : 40;
}

export function visibleDropdownHits() {
  return state.paletteFlat || [];
}

/** Spelled-out forms of an acronym query, e.g. "mfa" → "multifactor authentication". */
export function searchAbbrExpansions(raw) {
  let ex = "";
  try { ex = resolveAbbr(raw.toUpperCase(), "") || resolveAbbr(raw, ""); } catch { ex = ""; }
  return ex ? ex.split(" · ").map((t) => t.trim()).filter(Boolean) : [];
}

export function runSearch(options = {}) {
  if (!state.index) {
    state.dropdownHits = [];
    state.paletteFlat = [];
    state.paletteCursor = 0;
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
  state.hits = raw.length >= 2 ? results.map((hit) => hit.id) : [];
  state.hitAncestors = new Set();
  state.hitCursor = 0;

  ensureGlossaryBuilt();
  const topicCap = raw.length >= 2 ? 5 : (state.searchFilter !== "all" ? 24 : 8);
  const palette = queryPalette({
    query: raw,
    topicHits: results,
    pbqs: state.pbqPack?.scenarios || [],
    lensPack: state.lensPack,
    activeLensId: state.activeLensId,
    glossaryEntries: listGlossaryEntries(),
    limitPerGroup: { topics: topicCap, pbqs: 5, objectives: 5, glossary: 6 },
    expandAbbr: searchAbbrExpansions,
    resolveTopic: (hit) => {
      const node = state.index?.byId.get(hit.id);
      const sub = subjectOfNode(state.index, state.subjects, hit.id);
      return {
        title: node?.title || hit.id,
        summary: String(node?.summary || "").trim(),
        subjectTitle: sub?.title || "Topic",
      };
    },
  });
  state.paletteFlat = palette.flat;
  state.paletteCursor = 0;

  if (els.matchLabel) {
    const total = palette.flat.length;
    els.matchLabel.textContent = (!raw && state.searchFilter === "all")
      ? ""
      : total ? `${total} ${total === 1 ? "result" : "results"}` : "No matches";
  }

  if (options.focus && palette.flat.length) {
    activatePaletteItem(0);
    return;
  }
  renderSearchDropdown(palette, results);
}

export function markCurrentHit() {
  const id = state.hits[state.hitCursor];
  if (!id) return;
  if (els.matchLabel) els.matchLabel.textContent = `${state.hitCursor + 1} / ${state.hits.length}`;
  state.outlineScrollTo = id;
  app.flushOutlineScroll?.();
}

function cleanSnippetText(s) {
  return String(s || "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/g, "$1$2")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*|`/g, "");
}

export function snippetHtml(snippet) {
  if (!snippet) return "";
  return `<span class="sr-snip">${escapeHtml(cleanSnippetText(snippet.before))}<mark class="sr-mark">${escapeHtml(cleanSnippetText(snippet.match))}</mark>${escapeHtml(cleanSnippetText(snippet.after))}</span>`;
}

function paletteItemHtml(item, q) {
  const active = item.flatIndex === state.paletteCursor;
  const optId = `cmd-opt-${item.flatIndex}`;
  const badgeCls = item.kind === "pbq"
    ? "sr-badge sr-badge-pbq"
    : item.kind === "objective"
      ? "sr-badge sr-badge-obj"
      : item.kind === "glossary"
        ? "sr-badge sr-badge-gloss"
        : "sr-badge";
  const mine = item.noteMatch ? `<span class="sr-badge sr-note">My note</span>` : "";
  const badge = item.badge ? `<span class="${badgeCls}">${escapeHtml(item.badge)}</span>` : "";
  const cleanSub = item.subtitle ? cleanSnippetText(item.subtitle) : "";
  const snip = item.snippet
    ? snippetHtml(item.snippet)
    : cleanSub
      ? `<span class="sr-snip">${escapeHtml(cleanSub.slice(0, 115))}${cleanSub.length > 115 ? "…" : ""}</span>`
      : "";
  return `<div id="${optId}" class="sr-item${active ? " active" : ""}" role="option" tabindex="-1" aria-selected="${active ? "true" : "false"}" data-pal-index="${item.flatIndex}">
    <span class="sr-top">
      <span class="sr-title">${highlightTitle(item.title, item.alt || q)}</span>
      <span class="sr-badges">${mine}${badge}</span>
    </span>
    ${snip}
  </div>`;
}

export function renderSearchDropdown(paletteArg, topicHitsArg) {
  const box = els.searchResults;
  if (!box) return;
  const q = state.query.trim();
  const filters = SEARCH_FILTERS.map((item) => {
    const on = state.searchFilter === item.id;
    return `<button type="button" class="sr-pill${on ? " on" : ""}" data-sr-filter="${item.id}" aria-pressed="${on ? "true" : "false"}">${item.label}</button>`;
  }).join("");

  const topicHits = topicHitsArg || state.dropdownHits || [];
  const palette = paletteArg || { groups: [], flat: state.paletteFlat || [] };
  const alts = q.length >= 2 ? topicHits.alternatives || [] : [];
  const altNote = alts.length
    ? `<p class="sr-alt">${topicHits.some((h) => !h.alt) ? "Also showing" : "No exact match. Showing"} ${alts.map((a) => `<b>${escapeHtml(a.query)}</b>`).join(", ")}</p>`
    : "";

  const groupsHtml = (palette.groups || []).map((group) => (
    `<div class="cmd-group" role="group" aria-label="${escapeHtml(group.label)}">
      <div class="cmd-group-label">${escapeHtml(group.label)}</div>
      ${group.items.map((item) => paletteItemHtml(item, q)).join("")}
    </div>`
  )).join("");

  const empty = groupsHtml
    ? ""
    : `<p class="sr-empty">${q.length >= 1 ? "No matches across topics, PBQs, objectives, or glossary." : state.searchFilter === "all" ? "Type to search topics, PBQs, exam objectives, or glossary terms." : "Nothing in this filter."}</p>`;

  const more = topicHits.length > 5 && q.length >= 2
    ? `<div class="sr-more">${topicHits.length - 5} more matching topics — refine your query to narrow down</div>`
    : "";

  box.innerHTML = `<div class="sr-filters" role="group" aria-label="Filter topics">${filters}</div>${altNote}<div id="search-results-list" class="sr-list" role="listbox" aria-label="Search results">${groupsHtml}</div>${empty}${more}`;
  const flat = palette.flat || [];
  const activeItem = flat[state.paletteCursor];
  els.search?.setAttribute("aria-expanded", String(Boolean(els.palette?.open && flat.length)));
  if (activeItem && els.search) els.search.setAttribute("aria-activedescendant", `cmd-opt-${activeItem.flatIndex}`);
  else els.search?.removeAttribute("aria-activedescendant");
}

export function movePaletteCursor(dir) {
  const flat = state.paletteFlat || [];
  if (!flat.length) return;
  const prevIdx = state.paletteCursor;
  const nextIdx = (prevIdx + dir + flat.length) % flat.length;
  state.paletteCursor = nextIdx;
  const box = els.searchResults;
  if (!box) return;
  const prevEl = box.querySelector(`[data-pal-index="${prevIdx}"]`);
  const nextEl = box.querySelector(`[data-pal-index="${nextIdx}"]`);
  if (prevEl) {
    prevEl.classList.remove("active");
    prevEl.setAttribute("aria-selected", "false");
  }
  if (nextEl) {
    nextEl.classList.add("active");
    nextEl.setAttribute("aria-selected", "true");
    nextEl.scrollIntoView({ block: "nearest" });
    els.search?.setAttribute("aria-activedescendant", nextEl.id);
  }
}

export function activatePaletteItem(index = state.paletteCursor) {
  const item = (state.paletteFlat || [])[index];
  if (!item) return;
  closePalette();
  if (item.kind === "topic") {
    app.openNode(item.id, { push: true });
    return;
  }
  if (item.kind === "pbq") {
    openRevise({ push: true, pbqId: item.id });
    return;
  }
  if (item.kind === "objective") {
    openRevise({ push: true, tab: "readiness", lensId: item.lensId, objectiveId: item.id });
    return;
  }
  if (item.kind === "glossary") {
    openGlossary({ slug: item.id, push: true });
  }
}

export function stepHit(dir) {
  if (!state.hits.length) return;
  state.hitCursor = (state.hitCursor + dir + state.hits.length) % state.hits.length;
  const id = state.hits[state.hitCursor];
  app.openNode(id, { push: false });
  markCurrentHit();
}
