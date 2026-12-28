// Derived indexes, term linker, backlinks, deferred builds, and due-count refresh.

import { buildAbbrIndex, setAbbrIndex } from "./abbr.js";
import { buildBacklinkIndex } from "./knowledge-graph.js";
import { buildGlossary } from "./glossary.js";
import { loadLenses } from "./lenses.js";
import { loadMcqPack } from "./mcq.js";
import { buildIndex, idsPassingDocFilter, materialize, normalizeNode } from "./model.js";
import { setTermLinker } from "./notes.js";
import { loadPbqPack } from "./pbq.js";
import { subjectAccentVar } from "./reader-polish.js";
import { getDueCount, getReviseStore, currentExamVersion } from "./revise.js";
import { subjectOfNode } from "./route.js";
import { isDue } from "./schedule.js";
import { nodeIdFromCardId, warmSearchExtras } from "./search.js";
import { lensNodeSet, readActiveLensId, sy0801NodeSet } from "./study-metrics.js";
import { app, cardScopeCache, deferred, els, LETTER_TITLE_RE, PALETTE, state } from "./state.js";

/** Return the accent color assigned to a node's top-level branch. */
export function branchColor(id) {
  if (!state.index || !id) return "var(--teal)";
  let cur = id;
  const seen = new Set();
  while (cur && !seen.has(cur)) {
    if (state.colors.has(cur)) return state.colors.get(cur);
    seen.add(cur);
    const parent = state.index.byId.get(cur)?.parentId;
    if (!parent || parent === state.index.rootId) break;
    cur = parent;
  }
  return state.colors.get(cur) || "var(--teal)";
}

export function normTermKey(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[™®©]/g, "")
    .replace(/[’']/g, "'")
    .replace(/\s+/g, " ")
    .replace(/[.:]+$/, "")
    .trim();
}

export function buildTermLinker(index) {
  const map = new Map();
  const add = (key, id, weight) => {
    const k = normTermKey(key);
    if (!k) return;
    if (k.length < 3 && !/^[a-z0-9]{2,5}$/.test(k)) return;
    if (LETTER_TITLE_RE.test(k)) return;
    const prev = map.get(k);
    if (prev && prev.weight >= weight) return;
    map.set(k, { id, weight });
  };
  for (const [id, node] of index.byId) {
    const title = node?.title || "";
    if (LETTER_TITLE_RE.test(title)) continue;
    add(title, id, 3);
    const m = title.match(/^(.+?)\s+\(([^)]+)\)\s*$/);
    if (m) {
      add(m[1], id, 2);
      const acr = m[2].trim();
      if (/^[A-Za-z0-9][A-Za-z0-9+./-]{1,15}$/.test(acr)) add(acr, id, 2);
    }
  }
  return (term) => {
    const k = normTermKey(term);
    if (!k) return "";
    if (map.has(k)) return map.get(k).id;
    const m = String(term || "").match(/^(.+?)\s+\(([^)]+)\)\s*$/);
    if (m) {
      const k1 = normTermKey(m[1]);
      const k2 = normTermKey(m[2]);
      if (map.has(k1)) return map.get(k1).id;
      if (k2.length >= 2 && map.has(k2)) return map.get(k2).id;
    }
    return "";
  };
}

export function rebuildDerived() {
  cardScopeCache.clear();
  const nodes = materialize(state.baseNodes, state.edits);
  state.index = buildIndex(nodes);
  state.baseById = new Map(state.baseNodes.map((n) => [String(n.id), normalizeNode(n)]));
  app.buildSubjects();
  state.colors = new Map();
  for (const subj of state.subjects || []) {
    state.colors.set(subj.rootId, subjectAccentVar(subj.slug || subj.rootId));
  }
  const level1 = state.index.children.get(state.index.rootId) || [];
  level1.forEach((id, i) => {
    if (!state.colors.has(id)) {
      const v = subjectAccentVar(id);
      state.colors.set(id, v !== "var(--teal)" ? v : PALETTE[i % PALETTE.length]);
    }
  });
  if (state.selected && !state.index.byId.has(state.selected)) {
    state.selected = null;
    state.editing = false;
  }
  const alive = state.index.byId;
  for (const id of [...state.expanded]) if (!alive.has(id)) state.expanded.delete(id);
  state.filter = idsPassingDocFilter(state.index, state.doc);
  app.fillDocFilter();
  setTermLinker(state.index ? buildTermLinker(state.index) : null);
  setAbbrIndex(buildAbbrIndex(state.index, { subjects: state.subjects, nodeBranch: state.nodeBranch }));
  rebuildBacklinks();
  // The glossary and the search index are only needed when someone opens the
  // glossary or searches, so they are built just after the first draw (or at
  // once, on first use, if that comes sooner). Same inputs, same results.
  state.searchIndex = null;
  refreshDueNodes();
  deferred.glossary = true;
  deferred.search = true;
  scheduleDeferredBuild();
}

export function ensureGlossaryBuilt() {
  if (!deferred.glossary) return;
  deferred.glossary = false;
  if (state.index) buildGlossary(state.index, { subjects: state.subjects, nodeBranch: state.nodeBranch });
}

export function ensureSearchBuilt() {
  if (!deferred.search) return;
  app.rebuildSearchIndex();
}

export function cancelDeferredBuild() {
  clearTimeout(deferred.timer);
  if (deferred.idle && typeof cancelIdleCallback === "function") cancelIdleCallback(deferred.idle);
  deferred.timer = 0;
  deferred.idle = 0;
}

export function scheduleDeferredBuild() {
  cancelDeferredBuild();
  const later = (fn) => {
    if (typeof requestIdleCallback === "function") deferred.idle = requestIdleCallback(fn, { timeout: 1500 });
    else deferred.timer = setTimeout(fn, 50);
  };
  // Let the first frame paint, then do one piece per idle slot.
  deferred.timer = setTimeout(() => later(() => {
    ensureGlossaryBuilt();
    later(() => {
      ensureSearchBuilt();
      later(() => warmSearchExtras(state.searchIndex));
    });
  }), 0);
}

export function branchInfo(nodeId) {
  if (!state.index) return { branchId: "", branchTitle: "" };
  const subject = subjectOfNode(state.index, state.subjects, nodeId);
  if (subject) {
    return {
      branchId: subject.branchId || subject.slug || "",
      branchTitle: subject.title || subject.slug || "",
    };
  }
  const branchId = state.nodeBranch.get(nodeId) || "";
  const root = state.index.byId.get(state.index.rootId);
  return { branchId, branchTitle: root?.title || "" };
}

export function rebuildBacklinks() {
  if (!state.index) {
    state.backlinks = new Map();
    return;
  }
  const nodes = state.index.order.map((id) => state.index.byId.get(id));
  state.backlinks = buildBacklinkIndex(nodes, (node) => {
    const subject = subjectOfNode(state.index, state.subjects, node.id);
    if (subject) {
      return {
        subjectId: subject.slug || subject.branchId || "",
        subjectTitle: subject.title || subject.slug || "",
        subjectSlug: subject.slug || subject.branchId || "",
      };
    }
    const info = branchInfo(node.id);
    return {
      subjectId: info.branchId,
      subjectTitle: info.branchTitle,
      subjectSlug: info.branchId,
    };
  });
}

export function editedIds() {
  const ids = new Set(state.edits.added.map((n) => n.id));
  for (const id of Object.keys(state.edits.changed)) ids.add(id);
  return ids;
}

export function refreshDueNodes() {
  const ids = new Set();
  if (!state.index) {
    state.dueNodeIds = ids;
    return;
  }
  let store = null;
  try { store = getReviseStore(); } catch { store = null; }
  const now = Date.now();
  for (const [cardId, rec] of Object.entries(store?.cards || {})) {
    if (!isDue(rec, now)) continue;
    const nodeId = nodeIdFromCardId(cardId);
    if (nodeId && state.index.byId.has(nodeId)) ids.add(nodeId);
  }
  state.dueNodeIds = ids;
}

export function refresh() {
  rebuildDerived();
  if (app.searchIsActive()) app.runSearch({ focus: false });
  else {
    state.hits = [];
    state.dropdownHits = [];
    app.draw();
  }
  app.renderPanel();
}

export function paintDueBadge() {
  const n = state.dueCount || 0;
  if (!els.reviseBtn) return;
  els.reviseBtn.textContent = n > 0 ? `Revise · ${n} due` : "Revise";
  if (n > 0) els.reviseBtn.setAttribute("aria-label", `Revise, ${n} due`);
  else els.reviseBtn.removeAttribute("aria-label");
}

export function syncActiveLens(preferredId = undefined) {
  let saved = "";
  try { saved = readActiveLensId(localStorage); } catch { saved = ""; }
  const nextId = preferredId !== undefined ? String(preferredId || "").trim() : (state.activeLensId || saved);
  state.activeLensId = nextId;
  const ver = currentExamVersion();
  state.sy0801NodeIds = sy0801NodeSet(state.lensPack).nodeIds;
  state.activeLensNodeIds = lensNodeSet(state.lensPack, state.activeLensId, ver).nodeIds;
  if (els.overviewGrid) els.overviewGrid.dataset.key = "";
  if (state.mode === "overview") app.renderOverview?.();
  if (state.mode === "subject") {
    if (els.outlineTree) els.outlineTree.dataset.key = "";
    if (els.outlineFilters) els.outlineFilters.dataset.key = "";
    app.renderOutline?.();
  }
  if (els.palette?.open) app.refreshPaletteIfOpen?.();
}

export async function prefetchExamSidecars() {
  const key = state.key;
  if (!key) return;
  const [lensRes, pbqRes, mcqRes] = await Promise.allSettled([loadLenses(key), loadPbqPack(key), loadMcqPack(key)]);
  if (state.key !== key) return;
  if (lensRes.status === "fulfilled" && lensRes.value) {
    state.lensPack = lensRes.value;
    state.sy0801NodeIds = sy0801NodeSet(lensRes.value).nodeIds;
  }
  if (pbqRes.status === "fulfilled" && pbqRes.value) {
    state.pbqPack = pbqRes.value;
  }
  if (mcqRes.status === "fulfilled" && mcqRes.value) {
    state.mcqPack = mcqRes.value;
  }
  syncActiveLens();
}

export function refreshDueBadge({ redrawOverview = true } = {}) {
  state.dueCount = getDueCount();
  paintDueBadge();
  refreshDueNodes();
  if (state.searchFilter === "due") app.refreshSearchIfActive();
  if (redrawOverview && state.mode === "overview" && els.overviewGrid) {
    els.overviewGrid.dataset.key = "";
    app.renderOverview();
  }
  if (state.mode === "subject" && els.outlineTree) {
    els.outlineTree.dataset.key = "";
    app.renderOutline?.();
  }
}
