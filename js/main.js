import {
  DEFAULT_ITERATIONS,
  EDITS_AAD,
  b64ToBytes,
  decryptJson,
  decryptUtf8,
  deriveKey,
  encryptUtf8,
} from "./crypto.js";
import { createSealedStorage } from "./sealed-storage.js";
import { LEGACY_KEY_STORE, forgetKey, readSavedKey, saveKey } from "./keystore.js";
import { layoutMap, assignSides, assignSidesEven, assignSidesRight } from "./layout.js";
import {
  formatHash,
  parseHash,
  subjectOfNode,
  isUnder,
  sortSubjects,
  slugifyTitle,
} from "./route.js";
import {
  ancestorIds,
  buildIndex,
  diffNode,
  docLabel,
  editCount,
  emptyEdits,
  filterHidesChildren,
  idsPassingDocFilter,
  materialize,
  normalizeEdits,
  normalizeNode,
  orphanIds,
  safeUrl,
  subtreeIds,
  wouldCycle,
} from "./model.js";
import { escapeHtml, highlightTitle, initDiagramZoom, renderDepth, renderFullNotes, renderYourNotes, renderKeyTerms, renderKeyPoints, renderStudyLayers, renderLead, hasOriginalToggle, setTermLinker, YOUR_NOTES_LABEL, SHOW_ORIGINAL, SHOW_TIDIED, FULL_NOTES_LABEL } from "./notes.js";
import { buildBacklinkIndex } from "./backlinks.js";
import { initPuzzles } from "./puzzle.js";
import { initExploded, inertExplodedClone } from "./exploded.js";
import { RAIL_COLLAPSED_CLASS, applyRailToggle, readRailCollapsed, relatedPages, renderPageRail, writeRailCollapsed } from "./rail.js";
import { initRevise, showRevise, hideRevise, isReviseVisible, clearReviseSession, getReviseSnapshot, restoreRevise, openReviseForScope, getDueCount, prepareToLeaveRevise, getReviseStore, reloadReviseFromStorage, adoptExternalProgress, applyImportedExamVersion, currentExamVersion } from "./revise.js";
import { collectTermsForNode, keyPointsCardId, keyPointsOf, parsePracticePairs, practiceCardId, termCardId } from "./cards.js";
import { isDue, statsForCards } from "./schedule.js";
import { tierFor, tierLabel } from "./readiness.js";
import {
  createSearchIndex,
  nodeIdFromCardId,
  patchSearchNote,
  searchTopics,
  warmSearchExtras,
} from "./search.js";
import {
  AUTOFOLD_KEY,
  BOOKMARKS_KEY,
  RECENT_KEY,
  THEME_KEY,
  VIEW_MODE_KEY,
  addInboxItem,
  cleanId,
  collectProgress,
  encryptProgress,
  inboxToJson,
  inboxToMarkdown,
  isEncryptedEnvelope,
  loadInbox,
  loadMockHistory,
  loadNotes,
  mergeProgress,
  openInboxCount,
  pushRecent,
  readProgressPayload,
  removeInboxItem,
  updateInboxItem,
  upsertNote,
  writeProgress,
} from "./progress.js";
import { buildAbbrIndex, setAbbrIndex, wrapPanelAbbrs, bindAbbrTooltips, setGlossaryOpener, resolveAbbr } from "./abbr.js";
import { createGistSyncController, renderGistSyncSection } from "./gist-sync.js";
import { wireOfflineStatus } from "./offline.js";
import { buildGlossary, initGlossary, showGlossary, hideGlossary, isGlossaryVisible, clearGlossarySession, glossaryHash, getGlossaryEntry, glossarySlug } from "./glossary.js";

const PALETTE = [
  "#1a73e8",
  "#188038",
  "#e37400",
  "#9334e6",
  "#d01884",
  "#007b83",
  "#c5221f",
  "#7b1fa2",
  "#0d904f",
  "#b06000",
  "#3949ab",
  "#00838f",
  "#ad1457",
  "#558b2f",
];

const LOCK_FLAG = "kc-locked";
const DATA_BASE = new URL("../data/", import.meta.url);

// Personal notes and inbox captures are encrypted at rest with the unlock key
// (see sealed-storage.js). Every other key passes through to localStorage.
const store = createSealedStorage(localStorage, {
  onError: (err) => {
    console.error(err);
    toast("Could not save personal notes on this device");
  },
});

function readViewMode() {
  try {
    const v = localStorage.getItem(VIEW_MODE_KEY);
    if (v === "map" || v === "outline") return v;
  } catch { /* ignore */ }
  return "map";
}

function readAutoFold() {
  try {
    const v = localStorage.getItem(AUTOFOLD_KEY);
    if (v === "0" || v === "false" || v === "off") return false;
  } catch { /* ignore */ }
  return true;
}

const $ = (id) => document.getElementById(id);

const els = {
  gate: $("gate"),
  gateForm: $("gate-form"),
  passphrase: $("passphrase"),
  remember: $("remember"),
  gateError: $("gate-error"),
  gateStatus: $("gate-status"),
  gateDemo: $("gate-demo"),
  savedRow: $("saved-row"),
  continueBtn: $("continue-saved"),
  forgetBtn: $("forget-saved"),
  app: $("app"),
  brand: $("brand"),
  breadcrumb: $("map-breadcrumb"),
  subjectSwitch: $("subject-switch"),
  count: $("count"),
  search: $("search"),
  searchResults: $("search-results"),
  inboxBtn: $("inbox-btn"),
  inboxCount: $("inbox-count"),
  inbox: $("inbox"),
  matchLabel: $("match-label"),
  docFilter: $("doc-filter"),
  sourceEmpty: $("source-empty"),
  sourceEmptyText: $("source-empty-text"),
  editsBtn: $("edits-btn"),
  editsMenu: $("edits-menu"),
  themeBtn: $("theme-btn"),
  gistStatus: $("gist-sync-status"),
  lockBtn: $("lock-btn"),
  offlineStatus: $("offline-status"),
  utilToggle: $("util-toggle"),
  utilMenu: $("util-menu"),
  reviseBtn: $("revise-btn"),
  progressFile: $("progress-import-file"),
  revise: $("revise"),
  glossaryBtn: $("glossary-btn"),
  glossary: $("glossary"),
  viewport: $("viewport"),
  world: $("world"),
  edges: $("edges"),
  nodes: $("nodes"),
  overviewGrid: $("overview-grid"),
  outlineView: $("outline-view"),
  outlineTree: $("outline-tree"),
  viewSwitch: $("view-switch"),
  viewMap: $("view-map"),
  viewOutline: $("view-outline"),
  panel: $("panel"),
  panelResizer: $("panel-resizer"),
  zoomLabel: $("zoom-label"),
  hint: $("hint"),
  modal: $("modal"),
  toast: $("toast"),
};

const state = {
  indexFile: null,
  key: null,
  saltB64: "",
  iterations: DEFAULT_ITERATIONS,
  baseNodes: [],
  edits: emptyEdits(),
  index: null,
  searchIndex: null,
  baseById: new Map(),
  sides: new Map(),
  colors: new Map(),
  expanded: new Set(),
  selected: null,
  editing: false,
  depthOpen: false,
  fullNotesOpen: false,
  showOriginal: false,
  sections: {},
  query: "",
  searchFilter: "all",
  dropdownHits: [],
  dueNodeIds: new Set(),
  hits: [],
  hitCursor: 0,
  doc: "",
  filter: null,
  hitAncestors: new Set(),
  cam: { x: 40, y: 40, k: 1 },
  userMoved: false,
  positions: new Map(),
  mode: "overview",
  slug: null,
  focusId: null,
  subjects: [],
  nodeBranch: new Map(),
  viewSides: new Map(),
  redirects: {},
  viewMode: readViewMode(),
  autoFold: readAutoFold(),
  outlineScrollTo: null,
  dueCount: 0,
  lastPanelId: null,
  backlinks: new Map(),
};

let pathKeep = null;
const cardScopeCache = new Map();
let recentNoted = null;

const nodeButtons = new Map();
let toastTimer = 0;
let searchTimer = 0;
let noteTimer = 0;
let noteDraft = null;
let gistSync = null;
let inboxOpen = false;
let inboxShowArchived = false;
let inboxEditingId = null;
const NOTE_SAVE_MS = 400;
let measureCtx = null;
let routeApplying = false;

function layoutRoot() {
  if (!state.index) return null;
  if (state.mode === "subject" && state.focusId && state.index.byId.has(state.focusId)) {
    return state.focusId;
  }
  return state.index.rootId;
}

function subjectBySlug(slug) {
  return state.subjects.find((s) => s.slug === slug) || null;
}

function sidesForCurrentView(rootId) {
  const id = rootId || layoutRoot() || state.index.rootId;
  if (state.mode === "overview") return assignSidesEven(id, state.index.children);
  return assignSidesRight(id, state.index.children);
}

function showingMap() {
  return state.mode === "subject" && state.viewMode !== "outline";
}

function topicCountLabel(n) {
  const count = Number(n) || 0;
  return count === 1 ? "1 topic" : `${count} topics`;
}

function subjectCountFor(id) {
  const found = state.subjects.find((s) => s.rootId === id);
  if (found) return found.count;
  return state.index ? subtreeIds(state.index, id).length : 0;
}

function currentRoute() {
  const subject = subjectBySlug(state.slug);
  return {
    mode: state.mode,
    slug: state.slug,
    focusId: state.focusId,
    selectedId: state.selected,
    subjectRootId: subject?.rootId || null,
    glossSlug: state.glossSlug || null,
    glossBranch: state.glossBranch || null,
  };
}

function normalizeHash(hash) {
  if (!hash || hash === "#") return "#/";
  return hash;
}

function writeRoute({ push = false, hist = undefined } = {}) {
  if (routeApplying || !state.index) return;
  const hash = formatHash(currentRoute());
  const st = hist === undefined
    ? (push ? null : (history.state && typeof history.state === "object" ? history.state : null))
    : hist;
  if (normalizeHash(location.hash) === normalizeHash(hash)) {
    if (hist !== undefined) history.replaceState(st, "", hash);
    return;
  }
  if (push) history.pushState(st, "", hash);
  else history.replaceState(st, "", hash);
}

function buildSubjects() {
  if (!state.index) {
    state.subjects = [];
    return;
  }
  const rootId = state.index.rootId;
  const kids = state.index.children.get(rootId) || [];
  const list = [];
  const used = new Set();
  for (const id of kids) {
    const node = state.index.byId.get(id);
    const branchId = state.nodeBranch.get(id);
    let slug = branchId && branchId !== "tree" ? branchId : slugifyTitle(node?.title);
    if (used.has(slug)) slug = `${slug}-${id}`;
    used.add(slug);
    list.push({
      slug,
      rootId: id,
      title: node?.title || slug,
      count: subtreeIds(state.index, id).length,
      branchId: branchId || null,
    });
  }
  state.subjects = sortSubjects(list);
}

function measureOf(id) {
  const node = state.index.byId.get(id);
  const root = id === layoutRoot();
  const overviewSubject = state.mode === "overview" && id !== state.index.rootId;
  const kids = visibleKids(id);
  const badge = !root && !overviewSubject && kids.length > 0;
  const font = root
    ? '600 18px Newsreader, "Iowan Old Style", Palatino, Georgia, serif'
    : '600 14px Inter, "Segoe UI", Helvetica, Arial, sans-serif';
  if (!measureCtx) measureCtx = document.createElement("canvas").getContext("2d");
  measureCtx.font = font;
  const textW = measureCtx.measureText(node?.title || "").width;
  if (overviewSubject) {
    const countLabel = topicCountLabel(subjectCountFor(id));
    measureCtx.font = '600 12px Inter, "Segoe UI", Helvetica, Arial, sans-serif';
    const countW = measureCtx.measureText(countLabel).width;
    return {
      w: Math.round(Math.min(320, Math.max(168, Math.max(textW, countW) + 56))),
      h: 72,
    };
  }
  const chrome = (root ? 40 : 42) + (badge ? 40 : 0);
  const max = root ? 380 : 260;
  const min = root ? 168 : 108;
  return {
    w: Math.round(Math.min(max, Math.max(min, textW + chrome))),
    h: root ? 54 : 40,
  };
}

function visibleKids(id) {
  if (state.mode === "overview" && id !== state.index.rootId) return [];
  const kids = state.index.children.get(id) || [];
  if (!state.filter) return kids;
  return kids.filter((kid) => state.filter.has(kid));
}

function passes(id) {
  if (!state.filter) return true;
  return state.filter.has(id);
}


const LETTER_TITLE_RE = /^(?:glossary|course 1)\s+[–-]/i;

function normTermKey(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[™®©]/g, "")
    .replace(/[’']/g, "'")
    .replace(/\s+/g, " ")
    .replace(/[.:]+$/, "")
    .trim();
}

function buildTermLinker(index) {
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

function rebuildDerived() {
  cardScopeCache.clear();
  const nodes = materialize(state.baseNodes, state.edits);
  state.index = buildIndex(nodes);
  state.baseById = new Map(state.baseNodes.map((n) => [String(n.id), normalizeNode(n)]));
  state.sides = assignSides(state.index.rootId, state.index.children);
  state.colors = new Map();
  const level1 = state.index.children.get(state.index.rootId) || [];
  level1.forEach((id, i) => state.colors.set(id, PALETTE[i % PALETTE.length]));
  buildSubjects();
  const viewRoot = layoutRoot() || state.index.rootId;
  state.viewSides = sidesForCurrentView(viewRoot);
  if (state.selected && !state.index.byId.has(state.selected)) {
    state.selected = null;
    state.editing = false;
  }
  const alive = state.index.byId;
  for (const id of [...state.expanded]) if (!alive.has(id)) state.expanded.delete(id);
  state.filter = idsPassingDocFilter(state.index, state.doc);
  fillDocFilter();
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

const deferred = { glossary: false, search: false, timer: 0, idle: 0 };

function ensureGlossaryBuilt() {
  if (!deferred.glossary) return;
  deferred.glossary = false;
  if (state.index) buildGlossary(state.index, { subjects: state.subjects, nodeBranch: state.nodeBranch });
}

function ensureSearchBuilt() {
  if (!deferred.search) return;
  rebuildSearchIndex();
}

function cancelDeferredBuild() {
  clearTimeout(deferred.timer);
  if (deferred.idle && typeof cancelIdleCallback === "function") cancelIdleCallback(deferred.idle);
  deferred.timer = 0;
  deferred.idle = 0;
}

function scheduleDeferredBuild() {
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

function branchInfo(nodeId) {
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

function rebuildBacklinks() {
  if (!state.index) {
    state.backlinks = new Map();
    return;
  }
  const nodes = state.index.order.map((id) => state.index.byId.get(id));
  state.backlinks = buildBacklinkIndex(nodes, (node) => branchInfo(node.id));
}

function branchColor(id) {
  if (!state.index || id === state.index.rootId) return "#1f2a2e";
  let cur = id;
  const seen = new Set();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    if (state.colors.has(cur)) return state.colors.get(cur);
    cur = state.index.byId.get(cur)?.parentId;
  }
  return PALETTE[0];
}

function editedIds() {
  const ids = new Set(state.edits.added.map((n) => n.id));
  for (const id of Object.keys(state.edits.changed)) ids.add(id);
  return ids;
}

function draw() {
  pathKeep = pathKeepSet();
  const rootId = layoutRoot();
  const sides = state.viewSides && state.viewSides.size ? state.viewSides : state.sides;
  if (showingMap() || state.mode === "overview") {
    state.positions = layoutMap({
      rootId,
      children: state.index.children,
      measure: measureOf,
      isOpen: (id) => id === rootId || state.expanded.has(id),
      kidsOf: visibleKids,
      sides,
      colors: state.colors,
    });
    drawEdges();
    drawNodes();
  }
  const shown = state.positions.size;
  const allTotal = state.index.byId.size;
  const subject = subjectBySlug(state.slug);
  const focus = state.mode === "subject" ? (state.focusId || subject?.rootId) : null;
  const viewTotal = focus ? subtreeIds(state.index, focus).length : allTotal;
  const subjectN = state.subjects.length;
  if (state.doc || state.query) {
    els.count.textContent = `${shown} shown · ${allTotal} topics`;
  } else if (state.mode === "overview") {
    els.count.textContent = `${subjectN} subjects · ${allTotal} topics`;
  } else if (focus && focus !== subject?.rootId) {
    const title = state.index.byId.get(focus)?.title || "Branch";
    els.count.textContent = `${title} · ${topicCountLabel(viewTotal)}`;
  } else {
    els.count.textContent = topicCountLabel(viewTotal);
  }
  const n = editCount(state.edits);
  els.editsBtn.textContent = n ? `Edits ${n}` : "Edits";
  els.editsBtn.classList.toggle("has-edits", n > 0);
  const panelOpen = Boolean(state.selected);
  els.panel.classList.toggle("open", panelOpen);
  document.body.classList.toggle("panel-open", panelOpen);
  document.body.classList.toggle("overview-mode", state.mode === "overview");
  document.body.classList.toggle("outline-mode", state.mode === "subject" && state.viewMode === "outline");
  syncSurface();
  if (els.panelResizer) els.panelResizer.hidden = !isDesktopPanel() || !panelOpen;
  if (state._panelWasOpen !== panelOpen && !state.userMoved) {
    requestAnimationFrame(() => { if (!state.userMoved) fit(); });
  }
  state._panelWasOpen = panelOpen;
  updateHint();
  renderNav();
  syncSourceFilterNotice();
}

function updateHint() {
  if (!els.hint) return;
  els.hint.textContent = state.mode === "overview"
    ? "Drag to pan. Pinch or scroll to zoom. Tap a subject to open its map."
    : "Drag to pan. Pinch or scroll to zoom. Tap a topic to open it.";
}

function activeSourceLabel() {
  const sel = els.docFilter;
  const opt = sel?.selectedOptions?.[0];
  if (sel?.value && opt?.textContent) return opt.textContent.trim();
  return docLabel(state.doc);
}

function syncSourceFilterNotice() {
  const active = Boolean(state.doc);
  els.docFilter?.classList.toggle("is-active", active);
  const bare = Boolean(state.index) && filterHidesChildren(state.index, state.filter, layoutRoot());
  const box = els.sourceEmpty;
  if (!box) return;
  if (!bare) {
    box.hidden = true;
    return;
  }
  if (els.sourceEmptyText) {
    els.sourceEmptyText.textContent = `No topics in this view match the source "${activeSourceLabel()}".`;
  }
  box.hidden = false;
  if (els.hint) els.hint.hidden = true;
}

function clearSourceFilter() {
  state.doc = "";
  state.filter = null;
  if (els.docFilter) els.docFilter.value = "";
  draw();
  if (searchIsActive()) runSearch({ focus: false });
  else {
    state.userMoved = false;
    fit();
  }
}

function drawEdges() {
  const paths = [];
  for (const pos of state.positions.values()) {
    if (!pos.parentId) continue;
    const parent = state.positions.get(pos.parentId);
    if (!parent) continue;
    const a = edgePoint(parent, pos.x, pos.y);
    const b = edgePoint(pos, parent.x, parent.y);
    const dx = b.x - a.x;
    const c1 = a.x + dx * 0.55;
    const c2 = b.x - dx * 0.55;
    const pathClass = edgePathClass(pos.id, pos.parentId);
    const classAttr = pathClass ? ` class="${pathClass}"` : "";
    paths.push(
      `<path${classAttr} d="M ${a.x.toFixed(1)} ${a.y.toFixed(1)} C ${c1.toFixed(1)} ${a.y.toFixed(1)}, ${c2.toFixed(1)} ${b.y.toFixed(1)}, ${b.x.toFixed(1)} ${b.y.toFixed(1)}" stroke="${pos.color}" />`
    );
  }
  let minX = -400;
  let minY = -400;
  let maxX = 400;
  let maxY = 400;
  for (const p of state.positions.values()) {
    minX = Math.min(minX, p.x - p.w / 2 - 80);
    maxX = Math.max(maxX, p.x + p.w / 2 + 80);
    minY = Math.min(minY, p.y - p.h / 2 - 80);
    maxY = Math.max(maxY, p.y + p.h / 2 + 80);
  }
  const svg = els.edges;
  svg.setAttribute("viewBox", `${minX} ${minY} ${maxX - minX} ${maxY - minY}`);
  svg.style.left = `${minX}px`;
  svg.style.top = `${minY}px`;
  svg.style.width = `${maxX - minX}px`;
  svg.style.height = `${maxY - minY}px`;
  svg.innerHTML = paths.join("");
}

function edgePoint(node, tx, ty) {
  const dx = tx - node.x;
  const dy = ty - node.y;
  const a = node.w / 2 + 1;
  const b = node.h / 2 + 1;
  const len = Math.hypot(dx / a, dy / b) || 1;
  return { x: node.x + dx / len, y: node.y + dy / len };
}

function drawNodes() {
  const seen = new Set();
  const hits = new Set(state.hits);
  const current = state.hits[state.hitCursor];
  const touched = editedIds();
  for (const [id, pos] of state.positions) {
    seen.add(id);
    let btn = nodeButtons.get(id);
    const fresh = !btn;
    if (!btn) {
      btn = document.createElement("button");
      btn.type = "button";
      btn.className = "node";
      btn.dataset.id = id;
      nodeButtons.set(id, btn);
      els.nodes.appendChild(btn);
    }
    const node = state.index.byId.get(id);
    const root = id === layoutRoot();
    const overviewSubject = state.mode === "overview" && id !== state.index.rootId;
    const kids = visibleKids(id);
    const open = state.expanded.has(id);
    btn.classList.toggle("root", root);
    btn.classList.toggle("overview-subject", overviewSubject);
    btn.classList.toggle("selected", id === state.selected);
    btn.classList.toggle("match", hits.has(id));
    btn.classList.toggle("current", id === current);
    btn.classList.toggle("edited", touched.has(id));
    btn.classList.toggle("dim", state.query.trim().length >= 2 && !hits.has(id) && !state.hitAncestors.has(id));
    btn.classList.toggle("path-dim", Boolean(pathKeep) && !pathKeep.has(id));
    btn.style.left = `${pos.x}px`;
    btn.style.top = `${pos.y}px`;
    btn.style.width = `${pos.w}px`;
    btn.style.height = `${pos.h}px`;
    btn.style.setProperty("--c", pos.color);
    btn.setAttribute("aria-pressed", id === state.selected ? "true" : "false");
    btn.title = overviewSubject
      ? `${node.title} · ${topicCountLabel(subjectCountFor(id))}`
      : node.title;
    const badge = !root && !overviewSubject && kids.length
      ? `<span class="badge">${open ? "–" : `+${kids.length}`}</span>`
      : "";
    const dot = root ? "" : `<span class="dot" aria-hidden="true"></span>`;
    const label = `<span class="label">${highlightTitle(node.title, state.query)}</span>`;
    const count = overviewSubject
      ? `<span class="topic-count">${escapeHtml(topicCountLabel(subjectCountFor(id)))}</span>`
      : "";
    const html = overviewSubject
      ? `<span class="overview-title">${dot}${label}</span>${count}`
      : `${dot}${label}${badge}`;
    if (btn.dataset.html !== html) {
      btn.innerHTML = html;
      btn.dataset.html = html;
    }
    if (fresh && !overviewSubject) btn.classList.add("enter");
  }
  for (const [id, btn] of nodeButtons) {
    if (!seen.has(id)) {
      btn.remove();
      nodeButtons.delete(id);
    }
  }
}


function applyCam() {
  els.world.style.transform = `translate(${state.cam.x}px, ${state.cam.y}px) scale(${state.cam.k})`;
  els.zoomLabel.textContent = `${Math.round(state.cam.k * 100)}%`;
}

function zoomAt(sx, sy, nextK) {
  const k = clamp(nextK, 0.08, 2.4);
  const wx = (sx - state.cam.x) / state.cam.k;
  const wy = (sy - state.cam.y) / state.cam.k;
  state.cam.k = k;
  state.cam.x = sx - wx * k;
  state.cam.y = sy - wy * k;
  applyCam();
}

function fit(idSet) {
  const rect = els.viewport.getBoundingClientRect();
  if (rect.width < 20 || rect.height < 20) return;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let any = false;
  for (const [id, p] of state.positions) {
    if (idSet && !idSet.has(id)) continue;
    any = true;
    minX = Math.min(minX, p.x - p.w / 2);
    maxX = Math.max(maxX, p.x + p.w / 2);
    minY = Math.min(minY, p.y - p.h / 2);
    maxY = Math.max(maxY, p.y + p.h / 2);
  }
  if (!any) return;
  const padL = 28;
  const padR = 28;
  const padT = 24;
  const padB = 96;
  const bw = Math.max(40, maxX - minX);
  const bh = Math.max(40, maxY - minY);
  const k = clamp(Math.min((rect.width - padL - padR) / bw, (rect.height - padT - padB) / bh), 0.08, 1.15);
  state.cam.k = k;
  state.cam.x = padL + (rect.width - padL - padR - bw * k) / 2 - minX * k;
  state.cam.y = padT + (rect.height - padT - padB - bh * k) / 2 - minY * k;
  applyCam();
}

function ensureVisible(id) {
  const p = state.positions.get(id);
  if (!p) return;
  const rect = els.viewport.getBoundingClientRect();
  const sx = state.cam.x + p.x * state.cam.k;
  const sy = state.cam.y + p.y * state.cam.k;
  const m = 48;
  if (sx < m || sy < m || sx > rect.width - m || sy > rect.height - m) {
    state.cam.x = rect.width / 2 - p.x * state.cam.k;
    state.cam.y = rect.height / 2 - p.y * state.cam.k;
    applyCam();
  }
}

function clamp(n, a, b) {
  return Math.max(a, Math.min(b, n));
}

function captureReturnState() {
  const panel = els.panel;
  const details = panel
    ? [...panel.querySelectorAll("details")].map((d, i) => ({ i, open: d.open, id: d.id || "" }))
    : [];
  const route = currentRoute();
  const node = state.selected && state.index?.byId.get(state.selected);
  let title = "Home";
  if (state.mode === "revise") title = "Revise";
  else if (state.mode === "glossary") title = "Glossary";
  else if (node?.title) title = node.title;
  const snap = {
    kind: state.mode === "revise" ? "revise" : state.mode === "glossary" ? "glossary" : (state.selected ? "topic" : "home"),
    route,
    hash: formatHash(route),
    title,
    panelScroll: panel?.scrollTop || 0,
    depthOpen: !!state.depthOpen,
    fullNotesOpen: !!state.fullNotesOpen,
    showOriginal: !!state.showOriginal,
    details,
    branch: subjectBySlug(state.slug)?.slug || state.nodeBranch.get(state.selected) || "",
    selectedId: state.selected,
  };
  if (state.mode === "revise") snap.revise = getReviseSnapshot();
  return snap;
}

function restorePanelUi(snap) {
  if (!snap || !els.panel) return;
  const list = [...els.panel.querySelectorAll("details")];
  for (const s of snap.details || []) {
    const d = (s.id && els.panel.querySelector("#" + CSS.escape(s.id))) || list[s.i];
    if (d) d.open = !!s.open;
  }
  requestAnimationFrame(() => {
    if (els.panel) els.panel.scrollTop = snap.panelScroll || 0;
  });
}

function openGlossary({ slug = null, branch = null, push = true } = {}) {
  if (!state.index) return;
  const already = state.mode === "glossary";
  const snap = already ? (history.state?.kcReturn || state.glossaryReturn) : captureReturnState();
  if (!already) {
    history.replaceState({ ...(history.state && typeof history.state === "object" ? history.state : {}), kcRestore: snap }, "", location.hash);
  }
  if (isReviseVisible()) hideRevise();
  state.glossaryReturn = snap;
  state.mode = "glossary";
  state.glossSlug = slug || null;
  state.glossBranch = branch || null;
  const hash = formatHash(currentRoute());
  const hist = { kcView: "glossary", glossSlug: slug || null, glossBranch: branch || null, kcReturn: snap };
  if (push) history.pushState(hist, "", hash);
  else history.replaceState(hist, "", hash);
  ensureGlossaryBuilt();
  showGlossary({ slug, branch, returnTo: snap && snap.kind !== "glossary" && snap.kind !== "home" ? snap : (snap?.kind === "topic" || snap?.kind === "revise" ? snap : null) });
  renderNav();
}

function leaveGlossary() {
  if (history.state?.kcReturn) {
    history.back();
    return;
  }
  const snap = state.glossaryReturn;
  hideGlossary();
  if (snap?.hash && snap.kind && snap.kind !== "glossary") {
    routeApplying = true;
    history.replaceState({ kcRestore: snap }, "", snap.hash);
    routeApplying = false;
    applyRoute({ fitMap: false, restore: snap });
    return;
  }
  openOverview({ push: false, fitMap: true });
}

function openTopicFromGlossary(id) {
  if (!id || !state.index?.byId.has(id)) return;
  hideGlossary();
  state.glossSlug = null;
  state.glossBranch = null;
  const subject = subjectOfNode(state.index, state.subjects, id);
  if (subject) openSubject(subject.slug, { selectedId: id, push: true, fitMap: true });
  else select(id, { toggle: false, push: true });
}

function openRevise({ push = true, branchId = null, sectionId = null, dueOnly = false } = {}) {
  if (!state.index) return;
  if (isGlossaryVisible()) hideGlossary();
  if (state.mode !== "revise") state.reviseReturn = currentRoute();
  state.mode = "revise";
  state.glossSlug = null;
  state.glossBranch = null;
  const scoped = Boolean(branchId || sectionId || dueOnly);
  if (scoped) openReviseForScope({ branchId, sectionId, dueOnly });
  writeRoute({ push });
  showRevise({ keepScope: scoped });
  renderNav();
}

function leaveRevise() {
  const ret = state.reviseReturn;
  state.reviseReturn = null;
  hideRevise();
  if (ret && ret.mode && ret.mode !== "revise") {
    history.back();
    return;
  }
  openOverview({ push: false, fitMap: true });
}

function applyRoute({ fitMap = false, restore = null } = {}) {
  if (!state.index) return;
  const parsed = parseHash(location.hash, { index: state.index, subjects: state.subjects, redirects: state.redirects });
  const canonical = formatHash({
    mode: parsed.mode,
    slug: parsed.slug,
    focusId: parsed.focusId,
    selectedId: parsed.selectedId,
    subjectRootId: subjectBySlug(parsed.slug)?.rootId || null,
    glossSlug: parsed.glossSlug || null,
    glossBranch: parsed.glossBranch || null,
  });
  if (normalizeHash(location.hash) !== normalizeHash(canonical)) {
    routeApplying = true;
    history.replaceState(history.state, "", canonical);
    routeApplying = false;
  }
  if (parsed.mode === "revise") {
    if (isGlossaryVisible()) hideGlossary();
    state.mode = "revise";
    state.glossSlug = null;
    state.glossBranch = null;
    showRevise();
    if (restore?.revise) restoreRevise(restore.revise);
    renderNav();
    return;
  }
  if (parsed.mode === "glossary") {
    if (state.mode === "revise" || isReviseVisible()) hideRevise();
    state.mode = "glossary";
    state.glossSlug = parsed.glossSlug || null;
    state.glossBranch = parsed.glossBranch || null;
    const returnTo = history.state?.kcReturn || state.glossaryReturn || null;
    const forBtn = returnTo && (returnTo.kind === "topic" || returnTo.kind === "revise") ? returnTo : null;
    ensureGlossaryBuilt();
    showGlossary({ slug: state.glossSlug, branch: state.glossBranch, returnTo: forBtn });
    renderNav();
    return;
  }
  if (isGlossaryVisible()) hideGlossary();
  if (state.mode === "revise" || isReviseVisible()) hideRevise();
  state.glossSlug = null;
  state.glossBranch = null;

  const prevMode = state.mode;
  const prevFocus = state.focusId;
  const prevSlug = state.slug;
  state.mode = parsed.mode;
  state.slug = parsed.slug;
  let focusId = parsed.mode === "overview"
    ? state.index.rootId
    : (parsed.focusId || subjectBySlug(parsed.slug)?.rootId || state.index.rootId);
  const subject = subjectBySlug(state.slug);
  if (state.mode === "subject" && subject && !isUnder(state.index, subject.rootId, focusId)) {
    focusId = subject.rootId;
  }
  state.focusId = focusId;
  let selected = parsed.selectedId && state.index.byId.has(parsed.selectedId) ? parsed.selectedId : null;
  if (selected && state.mode === "subject" && !isUnder(state.index, state.focusId, selected)) {
    state.focusId = subject?.rootId || state.focusId;
    if (!isUnder(state.index, state.focusId, selected)) selected = null;
  }
  state.selected = selected;
  state.editing = false;
  if (restore?.kind === "topic") {
    state.depthOpen = !!restore.depthOpen;
    state.fullNotesOpen = !!restore.fullNotesOpen;
    state.showOriginal = !!restore.showOriginal;
  } else {
    state.depthOpen = false;
    state.fullNotesOpen = false;
    state.showOriginal = false;
  }
  if (state.selected) {
    for (const a of ancestorIds(state.index, state.selected)) state.expanded.add(a);
    autoFoldAlongPath(state.selected);
    els.hint.hidden = true;
    if (state.mode === "subject" && state.viewMode === "outline") state.outlineScrollTo = state.selected;
  }
  const viewChanged = prevMode !== state.mode || prevFocus !== state.focusId || prevSlug !== state.slug;
  if (viewChanged) {
    state.viewSides = sidesForCurrentView(state.focusId || state.index.rootId);
    state.userMoved = false;
  }
  draw();
  renderPanel();
  if (restore?.kind === "topic") restorePanelUi(restore);
  const shouldFit = (fitMap || viewChanged) && restore?.kind !== "topic";
  requestAnimationFrame(() => {
    if (shouldFit) fit();
    if (state.selected) {
      revealBranch(state.selected);
      if (!shouldFit) ensureVisible(state.selected);
    }
    if (restore?.kind === "topic") restorePanelUi(restore);
  });
}

function openOverview({ push = true, fitMap = true } = {}) {
  if (isReviseVisible()) hideRevise();
  if (isGlossaryVisible()) hideGlossary();
  state.glossSlug = null;
  state.glossBranch = null;

  state.mode = "overview";
  state.slug = null;
  state.focusId = state.index.rootId;
  state.selected = null;
  state.editing = false;
  state.depthOpen = false;
  state.fullNotesOpen = false;
  state.showOriginal = false;
  state.viewSides = sidesForCurrentView(state.index.rootId);
  state.userMoved = false;
  writeRoute({ push });
  draw();
  renderPanel();
  if (fitMap) requestAnimationFrame(() => fit());
}

function openSubject(slug, { focusId = null, selectedId = null, push = true, fitMap = true } = {}) {
  if (isReviseVisible()) hideRevise();
  if (isGlossaryVisible()) hideGlossary();
  state.glossSlug = null;
  state.glossBranch = null;

  const subject = subjectBySlug(slug);
  if (!subject) {
    openOverview({ push, fitMap });
    return;
  }
  const nextFocus = focusId && isUnder(state.index, subject.rootId, focusId) ? focusId : subject.rootId;
  const viewChanged = state.mode !== "subject" || state.slug !== slug || state.focusId !== nextFocus;
  state.mode = "subject";
  state.slug = slug;
  state.focusId = nextFocus;
  const nextSelected = selectedId && isUnder(state.index, nextFocus, selectedId) ? selectedId : null;
  state.selected = nextSelected;
  state.editing = false;
  state.depthOpen = false;
  state.fullNotesOpen = false;
  state.showOriginal = false;
  if (state.selected) {
    for (const a of ancestorIds(state.index, state.selected)) state.expanded.add(a);
    autoFoldAlongPath(state.selected);
    els.hint.hidden = true;
    if (state.viewMode === "outline") state.outlineScrollTo = state.selected;
  }
  if (viewChanged) {
    state.viewSides = sidesForCurrentView(state.focusId);
    state.userMoved = false;
  }
  writeRoute({ push });
  draw();
  renderPanel();
  if (fitMap || viewChanged) {
    requestAnimationFrame(() => {
      fit();
      if (state.selected) revealBranch(state.selected);
    });
  } else if (state.selected) {
    revealBranch(state.selected);
    requestAnimationFrame(() => ensureVisible(state.selected));
  }
}

function openNode(id, { push = true } = {}) {
  if (isReviseVisible()) hideRevise();

  if (!id || !state.index?.byId.has(id)) return;
  if (id === state.index.rootId) {
    openOverview({ push });
    return;
  }
  const subject = subjectOfNode(state.index, state.subjects, id);
  if (!subject) {
    openOverview({ push });
    return;
  }
  const keepFocus = state.mode === "subject" && state.slug === subject.slug && isUnder(state.index, state.focusId, id);
  const focusId = keepFocus ? state.focusId : subject.rootId;
  openSubject(subject.slug, { focusId, selectedId: id, push, fitMap: !keepFocus });
}

function clearSelection({ push = true } = {}) {
  if (!state.selected) return;
  state.lastPanelId = state.selected;
  state.selected = null;
  state.editing = false;
  state.depthOpen = false;
  state.fullNotesOpen = false;
  writeRoute({ push });
  draw();
  renderPanel();
}

function select(id, { toggle = false, push = true } = {}) {
  if (!id || !state.index.byId.has(id)) return;
  if (state.mode === "overview" && id !== state.index.rootId) {
    const subject = subjectOfNode(state.index, state.subjects, id);
    if (subject) {
      openSubject(subject.slug, { push });
      return;
    }
  }
  if (state.mode === "subject" && state.focusId && !isUnder(state.index, state.focusId, id)) {
    openNode(id, { push });
    return;
  }
  if (id === state.index.rootId && state.mode === "overview") {
    state.selected = id;
    state.editing = false;
    state.depthOpen = false;
    state.fullNotesOpen = false;
    state.showOriginal = false;
    els.hint.hidden = true;
    writeRoute({ push });
    draw();
    renderPanel();
    return;
  }
  state.selected = id;
  state.editing = false;
  state.depthOpen = false;
  state.fullNotesOpen = false;
  state.showOriginal = false;
  const kids = visibleKids(id);
  const canToggle = toggle && kids.length && id !== layoutRoot();
  const closing = canToggle && state.expanded.has(id);
  if (closing) {
    state.expanded.delete(id);
  } else {
    for (const a of ancestorIds(state.index, id)) state.expanded.add(a);
    if (canToggle) state.expanded.add(id);
    autoFoldAlongPath(id);
  }
  els.hint.hidden = true;
  writeRoute({ push });
  if (state.mode === "subject" && state.viewMode === "outline") state.outlineScrollTo = id;
  draw();
  renderPanel();
  revealBranch(id);
  requestAnimationFrame(() => ensureVisible(id));
}

function renderNav() {
  if (!els.breadcrumb || !state.index) return;
  const crumbs = [];
  crumbs.push({ kind: "home", label: "Home", current: state.mode === "overview" && !state.selected });
  if (state.mode === "revise") {
    crumbs[0].current = false;
    crumbs.push({ kind: "revise", label: "Revise", current: true });
  } else if (state.mode === "glossary") {
    crumbs[0].current = false;
    crumbs.push({ kind: "glossary", label: "Glossary", current: !state.glossSlug });
    if (state.glossSlug) {
      ensureGlossaryBuilt();
      const entry = getGlossaryEntry(state.glossSlug);
      crumbs.push({ kind: "glossary-entry", label: entry?.title || state.glossSlug, current: true });
    }
  } else if (state.mode === "subject" && state.slug) {
    const subject = subjectBySlug(state.slug);
    const subjectRoot = subject?.rootId;
    const trailEnd = state.selected || (state.focusId && state.focusId !== subjectRoot ? state.focusId : null);
    const trail = [];
    if (trailEnd && trailEnd !== subjectRoot) {
      const ids = [...ancestorIds(state.index, trailEnd)].reverse();
      for (const id of ids) {
        if (id === state.index.rootId || id === subjectRoot) continue;
        trail.push(id);
      }
      if (state.focusId && state.focusId !== subjectRoot && !trail.includes(state.focusId)) {
        trail.push(state.focusId);
      }
      if (state.selected && state.selected !== subjectRoot && !trail.includes(state.selected)) {
        trail.push(state.selected);
      }
    }
    const subjectCurrent = !trail.length && !state.selected;
    crumbs.push({
      kind: "subject",
      slug: state.slug,
      label: subject?.title || state.slug,
      current: subjectCurrent,
    });
    for (const id of trail) {
      const node = state.index.byId.get(id);
      const isSelected = id === state.selected;
      const isFocus = id === state.focusId && id !== subjectRoot;
      crumbs.push({
        kind: "node",
        id,
        slug: state.slug,
        label: node?.title || id,
        current: isSelected || (isFocus && !state.selected),
        focusable: Boolean((state.index.children.get(id) || []).length) && !isSelected,
      });
    }
  } else if (state.mode === "overview" && state.selected === state.index.rootId) {
    crumbs[0].current = true;
  }
  els.breadcrumb.replaceChildren();
  for (const crumb of crumbs) {
    const li = document.createElement("li");
    if (crumb.current) {
      const span = document.createElement("span");
      span.className = "current";
      span.textContent = crumb.label;
      span.setAttribute("aria-current", "page");
      li.appendChild(span);
    } else {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = crumb.label;
      if (crumb.kind === "home") btn.dataset.nav = "home";
      else if (crumb.kind === "glossary") btn.dataset.nav = "glossary";
      else if (crumb.kind === "subject") {
        btn.dataset.nav = "subject";
        btn.dataset.slug = crumb.slug;
      } else {
        btn.dataset.nav = crumb.focusable ? "focus" : "select";
        btn.dataset.id = crumb.id;
        btn.dataset.slug = crumb.slug;
      }
      li.appendChild(btn);
    }
    els.breadcrumb.appendChild(li);
  }

  if (els.subjectSwitch) {
    const options = [`<option value="">Home overview</option>`];
    for (const subject of state.subjects) {
      options.push(
        `<option value="${escapeHtml(subject.slug)}">${escapeHtml(subject.title)} (${subject.count})</option>`
      );
    }
    const html = options.join("");
    if (els.subjectSwitch.dataset.html !== html) {
      els.subjectSwitch.innerHTML = html;
      els.subjectSwitch.dataset.html = html;
    }
    const want = (state.mode === "subject" || state.mode === "revise") && state.slug ? state.slug : "";
    if (els.subjectSwitch.value !== want) els.subjectSwitch.value = want;
  }
  updateViewSwitch();
  document.title = state.mode === "revise"
    ? "Revise · Knowledge Compendium"
    : state.mode === "glossary"
    ? (state.glossSlug && (ensureGlossaryBuilt(), getGlossaryEntry(state.glossSlug))
      ? `${getGlossaryEntry(state.glossSlug).title} · Glossary`
      : "Glossary · Knowledge Compendium")
    : state.mode === "subject" && subjectBySlug(state.slug)
    ? `${subjectBySlug(state.slug).title} · Knowledge Compendium`
    : (state.index.byId.get(state.index.rootId)?.title || "Knowledge Compendium");
}

function onBreadcrumbClick(e) {
  const btn = e.target.closest("button[data-nav]");
  if (!btn || !els.breadcrumb.contains(btn)) return;
  const nav = btn.dataset.nav;
  if (nav === "home") openOverview({ push: true });
  else if (nav === "glossary") openGlossary({ push: true });
  else if (nav === "subject") openSubject(btn.dataset.slug, { push: true });
  else if (nav === "focus") openSubject(btn.dataset.slug || state.slug, { focusId: btn.dataset.id, push: true });
  else if (nav === "select") select(btn.dataset.id, { toggle: false, push: true });
}

function onSubjectSwitch(e) {
  const slug = e.target.value;
  if (!slug) openOverview({ push: true });
  else openSubject(slug, { push: true });
}

function sameAppUrl(href) {
  try {
    const url = new URL(href, location.href);
    if (url.origin !== location.origin) return false;
    const norm = (path) => path.replace(/\/index\.html$/i, "/").replace(/\/+$/, "") || "/";
    return norm(url.pathname) === norm(location.pathname);
  } catch {
    return false;
  }
}

function onAppLinkClick(e) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const link = e.target.closest("a[href]");
  if (!link) return;
  if (link.classList.contains("kc-abbr") || link.classList.contains("kc-abbr-tip-link")) return;
  if (!sameAppUrl(link.href)) return;
  const url = new URL(link.href, location.href);
  if (!url.hash) return;
  e.preventDefault();
  routeApplying = false;
  const target = normalizeHash(url.hash);
  if (normalizeHash(location.hash) !== target) history.pushState(null, "", target);
  applyRoute({ fitMap: true });
}

function revealBranch(id) {
  const extra = [];
  if (state.positions.has(id)) extra.push(id);
  if (state.expanded.has(id)) {
    for (const kid of visibleKids(id)) if (state.positions.has(kid)) extra.push(kid);
  }
  const rect = els.viewport.getBoundingClientRect();
  if (rect.width < 20 || !extra.length) return;
  const outside = (nid) => {
    const p = state.positions.get(nid);
    const sx = state.cam.x + p.x * state.cam.k;
    const sy = state.cam.y + p.y * state.cam.k;
    const hw = (p.w / 2) * state.cam.k + 16;
    const hh = (p.h / 2) * state.cam.k + 16;
    return sx - hw < 0 || sy - hh < 0 || sx + hw > rect.width || sy + hh > rect.height;
  };
  if (!extra.some(outside)) return;
  // Keep whatever is already on screen, and pull the new pills into that same view.
  let minX = (0 - state.cam.x) / state.cam.k;
  let minY = (0 - state.cam.y) / state.cam.k;
  let maxX = (rect.width - state.cam.x) / state.cam.k;
  let maxY = (rect.height - state.cam.y) / state.cam.k;
  for (const nid of extra) {
    const p = state.positions.get(nid);
    minX = Math.min(minX, p.x - p.w / 2 - 28);
    maxX = Math.max(maxX, p.x + p.w / 2 + 28);
    minY = Math.min(minY, p.y - p.h / 2 - 28);
    maxY = Math.max(maxY, p.y + p.h / 2 + 28);
  }
  const pad = 32;
  const bw = Math.max(40, maxX - minX);
  const bh = Math.max(40, maxY - minY);
  state.cam.k = clamp(Math.min((rect.width - pad) / bw, (rect.height - pad) / bh, state.cam.k), 0.12, 1.15);
  state.cam.x = (rect.width - (minX + maxX) * state.cam.k) / 2;
  state.cam.y = (rect.height - (minY + maxY) * state.cam.k) / 2;
  applyCam();
}

function pathKeepSet() {
  if (state.mode !== "subject" || !state.selected || !state.index?.byId.has(state.selected)) return null;
  if ((state.query || "").trim().length >= 2) return null;
  const keep = new Set(ancestorIds(state.index, state.selected));
  keep.add(state.selected);
  const root = layoutRoot();
  const open = state.selected === root || state.expanded.has(state.selected);
  if (open) {
    for (const kid of visibleKids(state.selected)) keep.add(kid);
  }
  return keep;
}

function edgePathClass(childId, parentId) {
  if (!pathKeep) return "";
  return pathKeep.has(childId) && pathKeep.has(parentId) ? "path-active" : "path-dim";
}

function collapseExpandedSubtree(id) {
  if (!state.index || !id) return;
  const stack = [id];
  const seen = new Set();
  while (stack.length) {
    const cur = stack.pop();
    if (seen.has(cur)) continue;
    seen.add(cur);
    state.expanded.delete(cur);
    for (const kid of state.index.children.get(cur) || []) stack.push(kid);
  }
}

function foldSiblingsOf(id) {
  const parentId = state.index.byId.get(id)?.parentId;
  if (!parentId) return;
  for (const sib of state.index.children.get(parentId) || []) {
    if (sib !== id) collapseExpandedSubtree(sib);
  }
}

function autoFoldAlongPath(id) {
  if (!state.autoFold || !state.index || !id) return;
  if ((state.query || "").trim().length >= 2) return;
  const root = layoutRoot();
  const chain = [...ancestorIds(state.index, id)].reverse();
  if (id !== root) chain.push(id);
  for (const cur of chain) {
    if (!cur || cur === root || cur === state.index.rootId) continue;
    foldSiblingsOf(cur);
  }
}

function setAutoFold(on) {
  state.autoFold = Boolean(on);
  try { localStorage.setItem(AUTOFOLD_KEY, state.autoFold ? "1" : "0"); } catch { /* ignore */ }
  syncAutoFoldButtons();
  if (state.autoFold && state.selected && state.mode === "subject") {
    autoFoldAlongPath(state.selected);
    draw();
    if (showingMap() && !state.userMoved) requestAnimationFrame(() => fit());
  }
}

function syncAutoFoldButtons() {
  const on = state.autoFold !== false;
  for (const id of ["autofold-btn", "outline-autofold"]) {
    const btn = $(id);
    if (!btn) continue;
    btn.setAttribute("aria-pressed", on ? "true" : "false");
  }
}

function updateViewSwitch() {
  if (!els.viewSwitch) return;
  els.viewSwitch.hidden = state.mode !== "subject";
  const map = state.viewMode !== "outline";
  els.viewMap?.setAttribute("aria-pressed", map ? "true" : "false");
  els.viewOutline?.setAttribute("aria-pressed", map ? "false" : "true");
}

function setViewMode(mode) {
  if (mode !== "map" && mode !== "outline") return;
  if (state.viewMode === mode) return;
  state.viewMode = mode;
  try { localStorage.setItem(VIEW_MODE_KEY, mode); } catch { /* ignore */ }
  if (mode === "outline" && state.selected) state.outlineScrollTo = state.selected;
  updateViewSwitch();
  draw();
  if (mode === "map") {
    state.userMoved = false;
    requestAnimationFrame(() => fit());
  }
}

function syncSurface() {
  const overview = state.mode === "overview";
  const outline = state.mode === "subject" && state.viewMode === "outline";
  const hideMap = overview || outline;
  if (els.viewport) {
    els.viewport.hidden = overview;
    els.viewport.classList.toggle("is-concealed", outline);
    if (hideMap) els.viewport.setAttribute("aria-hidden", "true");
    else els.viewport.removeAttribute("aria-hidden");
  }
  for (const el of document.querySelectorAll(".map-controls")) el.hidden = hideMap;
  if (els.hint) els.hint.hidden = hideMap || Boolean(state.selected);
  if (els.overviewGrid) els.overviewGrid.hidden = !overview;
  if (els.outlineView) els.outlineView.hidden = !outline;
  updateViewSwitch();
  syncAutoFoldButtons();
  if (overview) renderOverview();
  if (outline) renderOutline();
  else if (els.outlineTree) els.outlineTree.dataset.key = "";
  flushOutlineScroll();
  syncPhoneReaderChrome();
}

function readStoredIds(key) {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "[]");
    if (!Array.isArray(raw)) return [];
    const out = [];
    const seen = new Set();
    for (const item of raw) {
      const id = typeof item === "string" ? item : item?.id;
      if (typeof id !== "string" || !id || id.length > 120 || seen.has(id)) continue;
      seen.add(id);
      out.push(id);
    }
    return out;
  } catch {
    return [];
  }
}

function writeStoredIds(key, ids) {
  try { localStorage.setItem(key, JSON.stringify(ids)); } catch { /* ignore */ }
}

function liveStoredIds(key, limit) {
  const ids = readStoredIds(key).filter((id) => state.index?.byId.has(id) && id !== state.index.rootId);
  return limit ? ids.slice(0, limit) : ids;
}

function rememberRecent(id) {
  if (!id || !state.index?.byId.has(id) || id === state.index.rootId) return;
  try { pushRecent(localStorage, id); } catch { /* ignore */ }
  noteProgressTouched();
}

function noteOpenedTopic(id) {
  if (!id || recentNoted === id) return;
  recentNoted = id;
  rememberRecent(id);
}

function isBookmarked(id) {
  return readStoredIds(BOOKMARKS_KEY).includes(id);
}

function toggleBookmark(id) {
  if (!id || !state.index?.byId.has(id) || id === state.index.rootId) return;
  const cur = readStoredIds(BOOKMARKS_KEY);
  const next = cur.includes(id) ? cur.filter((x) => x !== id) : [id, ...cur].slice(0, 200);
  writeStoredIds(BOOKMARKS_KEY, next);
  noteProgressTouched();
  renderPanel();
  refreshSearchIfActive();
  if (els.overviewGrid) els.overviewGrid.dataset.key = "";
  if (state.mode === "overview") renderOverview();
}

function nodeHasRevisionCards(node) {
  if (!node) return false;
  if (keyPointsOf(node).length) return true;
  if (collectTermsForNode(node).length) return true;
  return parsePracticePairs(node.expanded || "").items.length > 0;
}

function topicHasRevisionCards(id) {
  if (!id || !state.index) return false;
  if (cardScopeCache.has(id)) return cardScopeCache.get(id);
  if (!subjectOfNode(state.index, state.subjects, id)) {
    cardScopeCache.set(id, false);
    return false;
  }
  const seen = new Set();
  const walk = (cur) => {
    if (!cur || seen.has(cur)) return false;
    seen.add(cur);
    if (nodeHasRevisionCards(state.index.byId.get(cur))) return true;
    for (const kid of state.index.children.get(cur) || []) {
      if (walk(kid)) return true;
    }
    return false;
  };
  const has = walk(id);
  cardScopeCache.set(id, has);
  return has;
}

function continuePill(id, starred) {
  const node = state.index.byId.get(id);
  const color = branchColor(id);
  const star = starred ? `<span class="ov-pill-star" aria-hidden="true">★</span>` : "";
  return `<button type="button" class="ov-pill" data-ov-node="${escapeHtml(id)}">
    <span class="dot" style="--c:${color}" aria-hidden="true"></span>
    <span class="ov-pill-title">${escapeHtml(node?.title || id)}</span>
    ${star}
  </button>`;
}

function continueStripHtml() {
  const bookIds = liveStoredIds(BOOKMARKS_KEY);
  const bookSet = new Set(bookIds);
  const recentIds = liveStoredIds(RECENT_KEY, 5).filter((id) => !bookSet.has(id));
  if (!bookIds.length && !recentIds.length) return "";
  const pills = [
    ...bookIds.map((id) => continuePill(id, true)),
    ...recentIds.map((id) => continuePill(id, false)),
  ].join("");
  return `<section class="ov-continue" aria-label="Continue and bookmarks">
    <div class="ov-continue-label">Continue & Bookmarks</div>
    <div class="ov-pills">${pills}</div>
  </section>`;
}

function mockStatusHtml() {
  let history = [];
  try { history = loadMockHistory(localStorage); } catch { return ""; }
  const latest = history[0];
  if (!latest) return "";
  const code = latest.examVersion === "701" ? "SY0-701" : "SY0-801";
  const mark = latest.passed ? "Pass" : "Below pass";
  return `<p class="ov-mock-status"><span>Latest mock</span> ${escapeHtml(code)} · ${latest.correct}/${latest.total} (${latest.pct}%) · ${escapeHtml(mark)}</p>`;
}

function renderOverview() {
  const grid = els.overviewGrid;
  if (!grid || !state.index) return;
  const root = state.index.byId.get(state.index.rootId);
  const title = root?.title || "Knowledge Compendium";
  const subjects = state.subjects;
  const topics = state.index.byId.size;
  const dueN = state.dueCount || 0;
  const dueBtn = dueN > 0
    ? `<button type="button" class="tool ov-due" data-ov-act="due">Due today (${dueN})</button>`
    : "";
  const cards = subjects.map((subject) => {
    const node = state.index.byId.get(subject.rootId);
    const color = branchColor(subject.rootId);
    const summary = String(node?.summary || "").replace(/\s+/g, " ").trim();
    const kids = (state.index.children.get(subject.rootId) || []).filter((id) => passes(id));
    const preview = kids.slice(0, 4);
    const extra = kids.length - preview.length;
    const chips = preview.map((id) => {
      const child = state.index.byId.get(id);
      return `<button type="button" class="ov-chip" data-ov-node="${escapeHtml(id)}">${escapeHtml(child?.title || id)}</button>`;
    }).join("");
    const more = extra > 0 ? `<span class="ov-more">+${extra} more</span>` : "";
    const chipsHtml = chips || more ? `<div class="ov-chips">${chips}${more}</div>` : "";
    const summaryHtml = summary ? `<span class="ov-summary">${escapeHtml(summary)}</span>` : "";
    return `<article class="ov-card" style="--c:${color}" data-ov-open="${escapeHtml(subject.slug)}">
      <div class="ov-card-top">
        <button type="button" class="ov-main" data-ov-open="${escapeHtml(subject.slug)}">
          <span class="ov-title"><span class="dot" style="--c:${color}" aria-hidden="true"></span><span class="ov-title-text">${escapeHtml(subject.title)}</span></span>
          <span class="ov-count">${escapeHtml(topicCountLabel(subject.count))}</span>
          ${summaryHtml}
        </button>
        <button type="button" class="ov-revise" data-ov-revise="${escapeHtml(subject.rootId)}">Revise</button>
      </div>
      ${chipsHtml}
    </article>`;
  }).join("");
  const html = `<div class="ov-wrap">
    <div class="ov-head">
      <div class="ov-head-text">
        <h1>${escapeHtml(title)}</h1>
        <p class="ov-count-line">${subjects.length} ${subjects.length === 1 ? "subject" : "subjects"} · ${topics} ${topics === 1 ? "topic" : "topics"}</p>
      </div>
      <div class="ov-actions">
        ${dueBtn}
        <button type="button" class="tool" data-ov-act="revise">Revise</button>
        <button type="button" class="tool" data-ov-act="glossary">Glossary</button>
      </div>
    </div>
    ${continueStripHtml()}
    ${mockStatusHtml()}
    <div class="ov-cards">${cards}</div>
  </div>`;
  if (grid.dataset.key === html) return;
  const top = grid.scrollTop;
  grid.innerHTML = html;
  grid.dataset.key = html;
  grid.scrollTop = top;
}

function onOverviewClick(e) {
  const grid = els.overviewGrid;
  if (!grid || !grid.contains(e.target)) return;
  const revise = e.target.closest("[data-ov-revise]");
  if (revise && grid.contains(revise)) {
    openRevise({ push: true, branchId: revise.dataset.ovRevise });
    return;
  }
  const act = e.target.closest("[data-ov-act]");
  if (act && grid.contains(act)) {
    if (act.dataset.ovAct === "revise") openRevise({ push: true });
    else if (act.dataset.ovAct === "due") openRevise({ push: true, dueOnly: true });
    else openGlossary({ push: true });
    return;
  }
  const chip = e.target.closest("[data-ov-node]");
  if (chip && grid.contains(chip)) {
    openNode(chip.dataset.ovNode, { push: true });
    return;
  }
  const open = e.target.closest("[data-ov-open]");
  if (open && grid.contains(open)) openSubject(open.dataset.ovOpen, { push: true });
}

function outlineRow(id, depth, seen = new Set()) {
  if (!id || seen.has(id) || depth > 80) return "";
  seen.add(id);
  const node = state.index.byId.get(id);
  if (!node) return "";
  const kids = visibleKids(id);
  const isRoot = id === layoutRoot();
  const open = isRoot || state.expanded.has(id);
  const color = branchColor(id);
  const selected = id === state.selected ? " selected" : "";
  const chevron = !isRoot && kids.length
    ? `<button type="button" class="ol-chevron" data-ol-toggle="${escapeHtml(id)}" aria-expanded="${open ? "true" : "false"}" aria-label="${open ? "Collapse" : "Expand"}"><span class="chev" aria-hidden="true"></span></button>`
    : `<span class="ol-chevron-spacer" aria-hidden="true"></span>`;
  const badge = !open && kids.length ? `<span class="ol-badge">${kids.length}</span>` : "";
  const row = `<div class="ol-row${selected}" role="treeitem" data-ol-id="${escapeHtml(id)}" aria-selected="${selected ? "true" : "false"}" aria-expanded="${kids.length ? String(open) : "false"}" style="--depth:${depth};--c:${color}"><span class="ol-accent" aria-hidden="true"></span>${chevron}<button type="button" class="ol-label" data-ol-select="${escapeHtml(id)}"><span class="dot" style="--c:${color}" aria-hidden="true"></span><span class="ol-title">${highlightTitle(node.title, state.query)}</span>${badge}</button></div>`;
  const children = open && kids.length
    ? `<div class="ol-children" role="group">${kids.map((kid) => outlineRow(kid, depth + 1, seen)).join("")}</div>`
    : "";
  return row + children;
}

function renderOutline() {
  const tree = els.outlineTree;
  const root = layoutRoot();
  if (!tree || !root || !state.index) return;
  const active = document.activeElement;
  const focusToggle = active?.dataset?.olToggle || "";
  const focusSelect = !focusToggle && active?.dataset?.olSelect ? active.dataset.olSelect : "";
  const html = outlineRow(root, 0);
  if (tree.dataset.key !== html) {
    tree.innerHTML = html;
    tree.dataset.key = html;
    const restore = focusToggle
      ? tree.querySelector(`[data-ol-toggle="${cssEscape(focusToggle)}"]`)
      : focusSelect
        ? tree.querySelector(`[data-ol-select="${cssEscape(focusSelect)}"]`)
        : null;
    restore?.focus({ preventScroll: true });
  }
}

function cssEscape(value) {
  if (window.CSS?.escape) return CSS.escape(value);
  return String(value).replace(/["\\]/g, "\\$&");
}

function flushOutlineScroll() {
  const id = state.outlineScrollTo;
  if (!id) return;
  state.outlineScrollTo = null;
  if (state.mode !== "subject" || state.viewMode !== "outline") return;
  const row = els.outlineTree?.querySelector(`[data-ol-id="${cssEscape(id)}"]`);
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  row?.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
}

function toggleExpanded(id) {
  if (!id || !state.index?.byId.has(id) || id === layoutRoot()) return;
  if (state.expanded.has(id)) {
    state.expanded.delete(id);
  } else {
    for (const a of ancestorIds(state.index, id)) state.expanded.add(a);
    state.expanded.add(id);
    autoFoldAlongPath(id);
  }
  draw();
}

function onOutlineClick(e) {
  const view = els.outlineView;
  if (!view || !view.contains(e.target)) return;
  const toggle = e.target.closest("[data-ol-toggle]");
  if (toggle && view.contains(toggle)) {
    e.preventDefault();
    toggleExpanded(toggle.dataset.olToggle);
    return;
  }
  const sel = e.target.closest("[data-ol-select]");
  if (sel && view.contains(sel)) select(sel.dataset.olSelect, { toggle: false, push: true });
}

function expandAll() {
  if (state.mode === "overview") return;
  const root = layoutRoot();
  const allowed = root ? new Set(subtreeIds(state.index, root)) : null;
  for (const [id, kids] of state.index.children) {
    if (allowed && !allowed.has(id)) continue;
    if ((state.filter ? kids.filter((k) => state.filter.has(k)) : kids).length) state.expanded.add(id);
  }
  if (root) state.expanded.add(root);
  draw();
  state.userMoved = false;
  fit();
}

function collapseAll() {
  if (state.mode === "overview") return;
  state.expanded = new Set();
  const root = layoutRoot();
  if (root) state.expanded.add(root);
  draw();
  state.userMoved = false;
  fit();
}

function expandSubtree(id) {
  if (state.mode === "overview" && id !== state.index.rootId) {
    const subject = subjectOfNode(state.index, state.subjects, id);
    if (subject) {
      openSubject(subject.slug, { push: true });
      return;
    }
  }
  const walk = (cur) => {
    const kids = visibleKids(cur);
    if (!kids.length) return;
    state.expanded.add(cur);
    for (const kid of kids) walk(kid);
  };
  walk(id);
  autoFoldAlongPath(id);
  draw();
}

function searchIsActive() {
  return state.query.trim().length >= 2 || state.searchFilter !== "all";
}

function refreshDueNodes() {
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

function rebuildSearchIndex() {
  deferred.search = false;
  if (!state.index) {
    state.searchIndex = null;
    state.dueNodeIds = new Set();
    return;
  }
  let notes = {};
  try { notes = { ...loadNotes(store) }; } catch { notes = {}; }
  if (noteDraft?.id) {
    const text = String(noteDraft.text || "");
    if (text.trim()) notes[noteDraft.id] = { text, updatedAt: notes[noteDraft.id]?.updatedAt || Date.now() };
    else delete notes[noteDraft.id];
  }
  state.searchIndex = createSearchIndex(state.index, notes);
  refreshDueNodes();
}

function refreshSearchIfActive() {
  if (!searchIsActive()) return;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => runSearch({ focus: false }), 140);
}

function runSearch(options = {}) {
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
      bookmarks: readStoredIds(BOOKMARKS_KEY),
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
    openNode(state.hits[0], { push: true });
    if (state.cam.k < 0.72) {
      state.cam.k = 0.72;
      applyCam();
    }
    markCurrentHit();
  } else {
    draw();
  }
  renderSearchDropdown();
}

/** Spelled-out forms of an acronym query, e.g. "mfa" → "multifactor authentication". */
function searchAbbrExpansions(raw) {
  let ex = "";
  try { ex = resolveAbbr(raw.toUpperCase(), "") || resolveAbbr(raw, ""); } catch { ex = ""; }
  return ex ? ex.split(" · ").map((t) => t.trim()).filter(Boolean) : [];
}

function markCurrentHit() {
  const id = state.hits[state.hitCursor];
  if (!id) return;
  els.matchLabel.textContent = `${state.hitCursor + 1} / ${state.hits.length}`;
  for (const btn of nodeButtons.values()) btn.classList.toggle("current", btn.dataset.id === id);
  ensureVisible(id);
}

function hideSearchDropdown() {
  if (els.searchResults) els.searchResults.hidden = true;
  els.search?.setAttribute("aria-expanded", "false");
}

function dropdownLimit() {
  return state.query.trim().length >= 2 ? 12 : 40;
}

function visibleDropdownHits() {
  return (state.dropdownHits || []).slice(0, dropdownLimit());
}

const SEARCH_FILTERS = [
  { id: "all", label: "All" },
  { id: "note", label: "Has note" },
  { id: "bookmark", label: "Bookmarked" },
  { id: "due", label: "Due" },
];

function snippetHtml(snippet) {
  if (!snippet) return "";
  return `<span class="sr-snip">${escapeHtml(snippet.before)}<mark class="sr-mark">${escapeHtml(snippet.match)}</mark>${escapeHtml(snippet.after)}</span>`;
}

function renderSearchDropdown() {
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

function stepHit(dir) {
  if (!state.hits.length) return;
  state.hitCursor = (state.hitCursor + dir + state.hits.length) % state.hits.length;
  const id = state.hits[state.hitCursor];
  select(id, { toggle: false });
  markCurrentHit();
  renderSearchDropdown();
}

function fillDocFilter() {
  const prev = state.doc;
  const counts = new Map();
  for (const node of state.index.byId.values()) {
    for (const doc of node.docs || []) counts.set(doc, (counts.get(doc) || 0) + 1);
  }
  const known = Object.keys(DOC_ORDER);
  const codes = [...counts.keys()].sort((a, b) => {
    const ia = known.indexOf(a);
    const ib = known.indexOf(b);
    if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    return a.localeCompare(b);
  });
  const options = [`<option value="">All sources</option>`];
  for (const code of codes) {
    options.push(
      `<option value="${escapeHtml(code)}">${escapeHtml(docLabel(code))} (${counts.get(code)})</option>`
    );
  }
  els.docFilter.innerHTML = options.join("");
  if ([...counts.keys()].includes(prev) || prev === "") els.docFilter.value = prev;
  else {
    state.doc = "";
    state.filter = null;
  }
}

const DOC_ORDER = {
  CS: 1, CT: 1, GC: 1, CY: 1, NM: 1, GG: 1, G1: 1, ME: 1, OV: 1, TB: 1,
};


function sectionsOf(node) {
  const ids = node?.sectionIds || [];
  return ids.map((id) => state.sections[id]).filter(Boolean);
}


function applyAbbrs() {
  const node = state.index?.byId.get(state.selected);
  const subject = node ? subjectOfNode(state.index, state.subjects, node.id) : subjectBySlug(state.slug);
  const branch = subject?.branchId || subject?.slug || state.nodeBranch?.get(state.selected) || "";
  if (els.panel) initDiagramZoom(els.panel);
  if (els.panel) initPuzzles(els.panel);
  if (els.panel) initExploded(els.panel);
  wrapPanelAbbrs(els.panel?.querySelector(".panel-body"), branch);
}

function fillFullNotes(node) {
  const body = $("full-notes-body");
  if (!body || body.dataset.ready === "1") return;
  body.innerHTML = renderFullNotes(sectionsOf(node), node, docLabel);
  body.dataset.ready = "1";
  applyAbbrs();
}


const PHONE_READER = "(max-width: 700px)";

function isPhoneReader() {
  return window.matchMedia(PHONE_READER).matches;
}

function closeMoreMenu() {
  const menu = els.panel?.querySelector(".panel-more-menu");
  const btn = els.panel?.querySelector(".panel-more-btn");
  if (menu) menu.hidden = true;
  if (btn) btn.setAttribute("aria-expanded", "false");
}

function toggleMoreMenu(btn) {
  const menu = els.panel?.querySelector(".panel-more-menu");
  if (!menu || !btn) return;
  const open = menu.hidden;
  menu.hidden = !open;
  btn.setAttribute("aria-expanded", open ? "true" : "false");
}

function syncPanelStickyHeight() {
  const top = els.panel?.querySelector(".panel-top");
  if (!els.panel) return;
  if (!top) {
    els.panel.style.removeProperty("--panel-sticky-h");
    return;
  }
  els.panel.style.setProperty("--panel-sticky-h", `${Math.ceil(top.getBoundingClientRect().height)}px`);
}

function syncPhoneReaderChrome() {
  const on = isPhoneReader() && Boolean(state.selected) && els.panel?.classList.contains("open");
  document.body.classList.toggle("phone-reader", on);
  const inertTargets = [
    document.querySelector("#app > header"),
    els.viewport,
    els.overviewGrid,
    els.outlineView,
    ...document.querySelectorAll(".map-controls, #hint"),
  ];
  const concealMap = state.mode === "overview" || (state.mode === "subject" && state.viewMode === "outline");
  for (const el of inertTargets) {
    if (!el) continue;
    const force = el === els.viewport && concealMap;
    if (on || force) el.setAttribute("inert", "");
    else el.removeAttribute("inert");
  }
}

function jumpBarHtml(items) {
  if (!items.length) return "";
  const buttons = items.map((item) => (
    `<button type="button" class="jump-link" data-act="jump" data-target="${item.id}">${item.label}</button>`
  )).join("");
  return `<nav class="jump-bar" aria-label="On this topic">${buttons}</nav>`;
}

function pageRailFor(node, jumpItems) {
  if (!node || !state.index) return "";
  const related = relatedPages({
    id: node.id,
    parentId: node.parentId,
    childrenOf: (id) => state.index.children.get(id) || [],
    titleOf: (id) => state.index.byId.get(id)?.title,
    cap: 6,
  });
  const keyTerms = Array.isArray(node.keyTerms) ? node.keyTerms : [];
  return renderPageRail({ jumpItems, keyTerms, related, collapsed: isRailCollapsed() });
}

function isRailCollapsed() {
  return document.documentElement.classList.contains(RAIL_COLLAPSED_CLASS);
}

function setRailCollapsed(collapsed, { persist = true } = {}) {
  document.documentElement.classList.toggle(RAIL_COLLAPSED_CLASS, Boolean(collapsed));
  if (persist) writeRailCollapsed(localStorage, collapsed);
  const rail = els.panel?.querySelector(".page-rail");
  const button = els.panel?.querySelector(".rail-toggle");
  applyRailToggle(button, rail, collapsed);
}

function initRailCollapsed() {
  setRailCollapsed(readRailCollapsed(localStorage), { persist: false });
}

function updateRailCurrent() {
  const links = els.panel?.querySelectorAll(".page-rail [data-act='jump']");
  if (!links || !links.length || !els.panel) return;
  const top = els.panel.querySelector(".panel-top");
  const sticky = top ? top.getBoundingClientRect().height : 0;
  const origin = els.panel.getBoundingClientRect().top + sticky + 12;
  let current = links[0];
  for (const link of links) {
    const el = document.getElementById(link.dataset.target);
    if (el && el.getBoundingClientRect().top <= origin + 8) current = link;
  }
  for (const link of links) {
    const on = link === current;
    link.classList.toggle("is-current", on);
    if (on) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  }
}

function panelStudyActions(id) {
  const bits = [];
  if (topicHasRevisionCards(id)) {
    const kids = (state.index.children.get(id) || []).length;
    const label = kids ? "Revise branch" : "Revise";
    bits.push(`<button type="button" class="panel-revise" data-act="revise-branch">${label}</button>`);
  }
  if (id !== state.index.rootId) {
    const on = isBookmarked(id);
    bits.push(`<button type="button" class="icon-btn panel-star${on ? " on" : ""}" data-act="bookmark" aria-pressed="${on ? "true" : "false"}" aria-label="${on ? "Remove bookmark" : "Bookmark topic"}">${on ? "★" : "☆"}</button>`);
  }
  return `<div class="panel-tools">${bits.join("")}${moreMenuHtml(id)}</div>`;
}

function moreMenuHtml(id) {
  const isRoot = id === state.index.rootId;
  return `<div class="panel-more">
      <button type="button" class="icon-btn panel-more-btn" data-act="toggle-more" aria-expanded="false" aria-haspopup="menu" aria-label="More actions">⋯</button>
      <div class="panel-more-menu" hidden role="menu">
        <button type="button" role="menuitem" data-act="edit">Edit</button>
        <button type="button" role="menuitem" data-act="add">Add subtopic</button>
        ${isRoot ? "" : `<button type="button" role="menuitem" data-act="move">Move</button>
        <button type="button" role="menuitem" class="danger" data-act="delete">Delete</button>`}
      </div>
    </div>`;
}

function schedulePersonalNote(id, text) {
  noteDraft = { id, text };
  const status = $("my-notes-status");
  if (status) status.textContent = "";
  const section = $("panel-my-notes");
  if (section) section.classList.toggle("is-empty", !String(text || "").trim());
  patchSearchNote(state.searchIndex, id, text, Date.now());
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => flushPersonalNote(), NOTE_SAVE_MS);
  refreshSearchIfActive();
}

function flushPersonalNote({ touch = true } = {}) {
  clearTimeout(noteTimer);
  noteTimer = 0;
  if (!noteDraft) return;
  const { id, text } = noteDraft;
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
  noteDraft = null;
  if (touch) noteProgressTouched();
  if (state.selected !== id) return;
  const status = $("my-notes-status");
  if (status) status.textContent = "Saved";
  const pip = $("note-pip");
  if (pip) pip.hidden = !String(text || "").trim();
}

function discardPersonalNoteDraft() {
  noteDraft = null;
  clearTimeout(noteTimer);
  noteTimer = 0;
}

function onPersonalNoteInput(e) {
  if (e.target?.id !== "my-notes-text") return;
  const id = state.selected;
  if (!id) return;
  schedulePersonalNote(id, e.target.value);
}

function savedNote(id) {
  return loadNotes(store)[cleanId(id)] || null;
}

function notePipHtml(id) {
  const has = Boolean(savedNote(id)?.text?.trim());
  return `<span class="note-pip" id="note-pip"${has ? "" : " hidden"} title="You have a note on this topic">Note</span>`;
}

function personalNoteHtml(id) {
  const text = savedNote(id)?.text || "";
  const empty = text.trim() ? "" : " is-empty";
  return `<section class="my-notes${empty}" id="panel-my-notes">
    <div class="my-notes-bar">
      <label class="my-notes-label" for="my-notes-text">My notes</label>
      <span class="my-notes-status" id="my-notes-status" aria-live="polite"></span>
    </div>
    <textarea id="my-notes-text" rows="3" placeholder="Scratch note for this topic">${escapeHtml(text)}</textarea>
  </section>`;
}

function topicReadinessHtml(node) {
  if (!node?.id) return "";
  const cards = [];
  if (keyPointsOf(node).length) cards.push({ id: keyPointsCardId(node.id) });
  const practice = parsePracticePairs(node.expanded || "");
  for (const item of practice.items || []) cards.push({ id: practiceCardId(node.id, item.n) });
  for (const term of collectTermsForNode(node)) cards.push({ id: termCardId(node.id, term.slug) });
  if (!cards.length) return "";
  let store;
  try { store = getReviseStore(); } catch { return ""; }
  const stats = statsForCards(store || { cards: {} }, cards);
  const started = stats.reviewed > 0 && stats.readiness != null;
  const tier = tierFor(stats.readiness, started);
  const name = tierLabel(tier);
  const label = started ? `${name} ${Math.round(stats.readiness)}%` : name;
  const detail = started
    ? `${name}, ${Math.round(stats.readiness)} percent readiness for this topic`
    : "Revision not started for this topic";
  return `<span class="readiness-pill tier-${tier}" title="${escapeHtml(detail)}">${escapeHtml(label)}</span>`;
}

function backlinksHtml(id) {
  const list = state.backlinks?.get(id) || [];
  if (!list.length) return "";
  const here = branchInfo(id).branchId;
  const chips = list.map((ref) => {
    const cross = ref.branchId && ref.branchId !== here && ref.branchTitle;
    const branch = cross ? `<span class="backlink-branch">${escapeHtml(ref.branchTitle)}</span>` : "";
    return `<button type="button" class="backlink-chip" data-act="open-ref" data-id="${escapeHtml(ref.id)}"><span class="backlink-title">${escapeHtml(ref.title)}</span>${branch}</button>`;
  }).join("");
  return `<section class="backlinks"><h2 class="backlinks-label">Referenced by (${list.length})</h2><div class="backlinks-list">${chips}</div></section>`;
}

function renderPanel() {
  flushPersonalNote();
  const id = state.selected;
  if (!id || !state.index.byId.has(id)) {
    const root = state.index.byId.get(state.index.rootId);
    els.panel.innerHTML = `
      <div class="empty-panel">
        <p class="eyebrow">Knowledge compendium</p>
        <h1>${escapeHtml(root?.title || "Compendium")}</h1>
        <p>${escapeHtml(root?.summary || "Select a topic on the map.")}</p>
        <p class="muted">${state.index.byId.size} topics. Click a branch to open it. Scroll to zoom, drag to move.</p>
        <p><button type="button" class="solid" data-act="open-glossary">A–Z glossary</button></p>
      </div>`;
    syncPanelStickyHeight();
    syncPhoneReaderChrome();
    return;
  }
  noteOpenedTopic(id);
  const node = state.index.byId.get(id);
  const crumbs = [...ancestorIds(state.index, id)].reverse();
  const crumbHtml = crumbs
    .map((cid) => `<button type="button" data-act="open" data-id="${escapeHtml(cid)}">${escapeHtml(state.index.byId.get(cid).title)}</button>`)
    .join(`<span class="sep">/</span>`);
  const kidLinks = (state.index.children.get(id) || [])
    .map((kid) => {
      const child = state.index.byId.get(kid);
      const hidden = state.filter && !state.filter.has(kid);
      if (hidden) return "";
      return `<button type="button" class="subtopic" data-act="open" data-id="${escapeHtml(kid)}"><span class="dot" style="--c:${branchColor(kid)}"></span>${escapeHtml(child.title)}</button>`;
    })
    .join("");
  const docs = (node.docs || [])
    .map((d) => `<button type="button" class="chip" data-act="filter-doc" data-doc="${escapeHtml(d)}">${escapeHtml(docLabel(d))}</button>`)
    .join("");
  const tags = (node.tags || []).filter((t) => t !== "grokimus-added").map((t) => `<span class="chip quiet">${escapeHtml(t)}</span>`).join("");
  const url = safeUrl(node.link);
  const link = url
    ? `<p class="outlink"><a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(node.linkLabel || url)}</a></p>`
    : "";
  const hiddenNote = state.filter && !state.filter.has(id) && id !== state.index.rootId
    ? `<p class="banner">Hidden by the current source filter.</p>`
    : "";
  const orphan = !node.parentId && id !== state.index.rootId || (node.parentId && !state.index.byId.has(node.parentId));
  const orphanNote = orphan ? `<p class="banner">This topic is not on the map because its parent is missing.</p>` : "";

  if (state.editing) {
    els.panel.innerHTML = `
      <div class="panel-top">
        <div class="panel-bar"><button type="button" class="textish" data-act="cancel-edit">Cancel</button><span>Edit topic</span><button type="button" class="textish strong" data-act="save">Save</button></div>
      </div>
      <div class="panel-body">
      <label class="field">Title<input id="f-title" value="${escapeHtml(node.title)}"></label>
      <label class="field">Summary<textarea id="f-summary" rows="3">${escapeHtml(node.summary)}</textarea></label>
      <label class="field">Your notes <span class="hint-text">tidied version, shown first on the topic</span><textarea id="f-tidy" rows="12">${escapeHtml(node.tidy || node.text || "")}</textarea></label>
      <label class="field">Original wording <span class="hint-text">kept verbatim; one tap away on the topic page</span><textarea id="f-text" rows="8">${escapeHtml(node.text)}</textarea></label>
      <label class="field">Expanded explanation <span class="hint-text">added by Grokimus; yours to edit</span><textarea id="f-expanded" rows="10">${escapeHtml(node.expanded || "")}</textarea></label>
      <label class="field">Key points <span class="hint-text">3–5 short revision bullets, one per line. Leave blank on headings and glossaries.</span><textarea id="f-keypoints" rows="5">${escapeHtml((node.keyPoints || []).join("\n"))}</textarea></label>
      <p class="hint-text">Lines that start with @@ name a source. ### is a heading, “- ” is a bullet, and “| a | b |” is a table.</p>
      <label class="field">Sources <span class="hint-text">codes, comma separated</span><input id="f-docs" value="${escapeHtml((node.docs || []).join(", "))}"></label>
      <label class="field">Tags<input id="f-tags" value="${escapeHtml((node.tags || []).join(", "))}"></label>
      <div class="row-actions"><button type="button" class="solid" data-act="save">Save on this device</button></div>
      </div>`;
    syncPanelStickyHeight();
    syncPhoneReaderChrome();
    return;
  }

  const ownNotes = String(node.tidy || "").trim() || String(node.text || "").trim();
  const hasExpanded = Boolean(String(node.expanded || "").trim());
  const grokimusAdded = (node.tags || []).includes("grokimus-added");
  const grokBadge = grokimusAdded
    ? `<span class="added-badge">Added by Grokimus</span>`
    : "";
  const canToggle = hasOriginalToggle(node);
  const yourNotes = ownNotes
    ? `<section class="your-notes">
         <div class="your-notes-bar">
           <div class="your-notes-label">${escapeHtml(YOUR_NOTES_LABEL)}</div>
           ${canToggle ? `<button type="button" class="wording-toggle" data-act="wording" aria-pressed="${state.showOriginal ? "true" : "false"}">${state.showOriginal ? escapeHtml(SHOW_TIDIED) : escapeHtml(SHOW_ORIGINAL)}</button>` : ""}
         </div>
         <div id="your-notes-body" class="notes"></div>
       </section>`
    : "";
  // Teaching lead (before Exam tips). If there is no owner text, show it in the open.
  // Exam tips, Memory aids and Practice are always visible, never behind More depth.
  const leadHtml = hasExpanded ? renderLead(node) : "";
  const hasLead = Boolean(leadHtml);
  const expandInOpen = hasLead && !ownNotes;
  const more = hasLead
    ? (expandInOpen
      ? `<div id="depth-body" class="notes grokimus-open"></div>`
      : `<button type="button" class="depth-btn" data-act="depth" aria-expanded="${state.depthOpen ? "true" : "false"}">${state.depthOpen ? "Hide depth" : "More depth"}</button>
       <div id="depth-body" class="notes" ${state.depthOpen ? "" : "hidden"}></div>`)
    : "";
  const studyLayers = renderStudyLayers(node);
  const fullSecs = sectionsOf(node);
  const fullNotes = fullSecs.length
    ? `<details class="full-notes" ${state.fullNotesOpen ? "open" : ""}>
         <summary>${escapeHtml(FULL_NOTES_LABEL)}</summary>
         <div id="full-notes-body" class="full-notes-body notes"></div>
       </details>`
    : "";

  const keyTermsHtml = renderKeyTerms(node);
  const keyPointsHtml = renderKeyPoints(node);
  const jumpItems = [];
  if (node.summary || ownNotes || hasLead) jumpItems.push({ id: "panel-explanation", label: "Explanation" });
  if (keyPointsHtml) jumpItems.push({ id: "panel-key-points", label: "Key points" });
  if (studyLayers.includes("id=\"panel-exam-tips\"")) jumpItems.push({ id: "panel-exam-tips", label: "Exam tips" });
  if (studyLayers.includes("id=\"panel-memory-aids\"")) jumpItems.push({ id: "panel-memory-aids", label: "Memory aids" });
  if (studyLayers.includes("id=\"panel-practice\"")) jumpItems.push({ id: "panel-practice", label: "Practice" });
  if (keyTermsHtml) jumpItems.push({ id: "panel-key-terms", label: "Key terms" });

  els.panel.innerHTML = `
    <div class="panel-top" style="--c:${branchColor(id)}">
      <div class="panel-bar">
        <button type="button" class="panel-back" data-act="close-panel" aria-label="Back to map">
          <span class="panel-back-label">Map</span>
          <span class="panel-back-x" aria-hidden="true">×</span>
        </button>
        <div class="crumbs">${crumbHtml}</div>
        ${topicReadinessHtml(node)}
        ${panelStudyActions(id)}
      </div>
      <h1>${escapeHtml(node.title)}${notePipHtml(id)}${grokBadge}</h1>
      ${jumpBarHtml(jumpItems)}
    </div>
    <div class="panel-body">
    <div class="panel-main">
    ${hiddenNote}${orphanNote}
    <div id="panel-explanation">
    ${node.summary ? `<p class="summary">${escapeHtml(node.summary)}</p>` : ""}
    ${link}
    ${docs || tags ? `<div class="chips">${docs}${tags}</div>` : ""}
    ${yourNotes}
    ${expandInOpen ? more : ""}
    ${keyPointsHtml}
    ${!expandInOpen ? more : ""}
    </div>
    ${studyLayers}
    ${keyTermsHtml}
    ${fullNotes}
    ${kidLinks ? `<h2 class="subhead">Subtopics</h2><div class="subtopics">${kidLinks}</div>` : ""}
    ${personalNoteHtml(id)}
    ${backlinksHtml(id)}
    </div>
    ${pageRailFor(node, jumpItems)}
    </div>`;

  const notesBody = $("your-notes-body");
  if (notesBody) notesBody.innerHTML = renderYourNotes(node, state.showOriginal);
  if ((expandInOpen || state.depthOpen) && hasLead) {
    const box = $("depth-body");
    if (box) box.innerHTML = renderDepth(node);
  }
  if (state.fullNotesOpen && fullSecs.length) fillFullNotes(node);
  applyAbbrs();
  requestAnimationFrame(() => {
    syncPanelStickyHeight();
    syncPhoneReaderChrome();
    updateRailCurrent();
  });
}

function readList(value) {
  return value.split(",").map((s) => s.trim()).filter(Boolean);
}

function saveForm() {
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

function commitNode(next) {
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

function addSubtopic() {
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

function newId() {
  const bytes = new Uint8Array(5);
  crypto.getRandomValues(bytes);
  return `e${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

function deleteSelected() {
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

function confirmDelete() {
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

function openMove() {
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

function renderMoveResults(query) {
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

function moveTo(parentId) {
  const id = state.selected;
  if (wouldCycle(state.index, id, parentId)) {
    toast("That would put the topic inside itself");
    return;
  }
  const node = { ...state.index.byId.get(id), parentId };
  commitNode(node);
  closeModal();
  toast("Moved on this device");
  refresh();
  ensureVisible(id);
}

function persistEdits() {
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

function editsKey() {
  return `kc-edits-v1:${state.saltB64.slice(0, 12)}`;
}

async function loadEdits() {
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

function exportEdits() {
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

function openImport() {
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

function confirmImport() {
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

function discardEdits() {
  els.editsMenu.hidden = true;
  openModal(`
    <h2>Discard edits</h2>
    <p>Remove every edit stored on this device? Topics you have not merged go back to the encrypted notes.</p>
    <div class="row-actions">
      <button type="button" data-act="modal-close">Cancel</button>
      <button type="button" class="danger solid" data-act="confirm-discard">Discard</button>
    </div>`);
}

async function confirmDiscard() {
  state.edits = emptyEdits();
  state.editsUnreadable = null;
  localStorage.removeItem(editsKey());
  closeModal();
  toast("Edits discarded");
  refresh();
}

function refresh() {
  rebuildDerived();
  if (searchIsActive()) runSearch({ focus: false });
  else {
    state.hits = [];
    state.dropdownHits = [];
    draw();
  }
  renderPanel();
}

let diagramReturnFocus = null;

function diagramHit(event) {
  if (event.button != null && event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  if (event.target.closest?.("a, summary, input, textarea, select, label")) return null;
  const zoom = event.target.closest?.(".kc-diagram-zoom");
  if (zoom) {
    const figure = zoom.closest("figure.kc-diagram");
    const plate = figure?.querySelector(".kc-diagram-plate") || zoom.closest(".kc-diagram-plate");
    return plate ? { plate, trigger: zoom } : null;
  }
  if (event.target.closest?.("button")) return null;
  if (event.target.closest?.("figure.kc-exploded [data-part]")) return null;
  const plate = event.target.closest?.(".kc-diagram-plate");
  if (!plate) return null;
  const figure = plate.closest("figure.kc-diagram");
  return { plate, trigger: figure?.querySelector(".kc-diagram-zoom") || plate };
}

function isDiagramShown(el) {
  if (!el || typeof getComputedStyle !== "function") return false;
  for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (!style) return false;
    if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
  }
  if (el instanceof HTMLElement && el.offsetParent === null) {
    const pos = getComputedStyle(el).position;
    if (pos !== "fixed" && pos !== "sticky") return false;
  }
  return true;
}

function lightboxFocusables() {
  const root = $("diagram-lightbox");
  if (!root || root.hidden) return [];
  return [...root.querySelectorAll("button, a[href], [tabindex]:not([tabindex='-1'])")].filter((el) => {
    if (el.hidden || el.disabled) return false;
    if (el.getAttribute("aria-hidden") === "true") return false;
    return true;
  });
}

function diagramSvg(plate) {
  const figure = plate?.closest?.("figure.kc-diagram") || plate;
  const scrolls = [...(figure?.querySelectorAll(".kc-diagram-scroll") || [])];
  for (const scroll of scrolls) {
    if (!isDiagramShown(scroll)) continue;
    const svg = [...scroll.querySelectorAll("svg")].find((node) => !node.closest(".kc-diagram-zoom") && isDiagramShown(node));
    if (svg) return svg;
  }
  const loose = [...(figure?.querySelectorAll("svg") || [])].filter((node) => !node.closest(".kc-diagram-zoom"));
  return loose.find((node) => isDiagramShown(node)) || null;
}

function openDiagramLightbox(plate, trigger) {
  const svg = diagramSvg(plate);
  const box = $("diagram-lightbox");
  const body = $("diagram-lightbox-body");
  if (!svg || !box || !body) return;
  body.replaceChildren(inertExplodedClone(svg.cloneNode(true)));
  const caption = plate.closest("figure")?.querySelector("figcaption")?.textContent?.replace(/\s+/g, " ").trim();
  const title = $("diagram-lightbox-title");
  if (title) title.textContent = caption || "Diagram";
  diagramReturnFocus = trigger instanceof HTMLElement ? trigger : document.activeElement;
  const app = $("app");
  const gate = $("gate");
  if (app) app.inert = true;
  if (gate) gate.inert = true;
  box.hidden = false;
  ($("diagram-lightbox-close") || box.querySelector("[data-diagram-close]"))?.focus();
}

function closeDiagramLightbox() {
  const box = $("diagram-lightbox");
  if (!box || box.hidden) return;
  box.hidden = true;
  $("diagram-lightbox-body")?.replaceChildren();
  const app = $("app");
  const gate = $("gate");
  if (app) app.inert = false;
  if (gate) gate.inert = false;
  const back = diagramReturnFocus;
  diagramReturnFocus = null;
  if (back instanceof HTMLElement && document.contains(back)) back.focus();
}

function onDiagramClick(event) {
  const hit = diagramHit(event);
  if (!hit) return;
  event.preventDefault();
  openDiagramLightbox(hit.plate, hit.trigger);
}

function onDiagramLightboxClick(event) {
  const box = $("diagram-lightbox");
  if (!box || box.hidden) return;
  if (event.target === box || event.target.closest?.("[data-diagram-close]")) closeDiagramLightbox();
}

function onDiagramLightboxKey(event) {
  const box = $("diagram-lightbox");
  if (!box || box.hidden) return;
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    closeDiagramLightbox();
    return;
  }
  if (event.key === "Enter" || event.key === " ") return;
  if (event.key === "Tab") {
    const items = lightboxFocusables();
    if (!items.length) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !box.contains(active))) {
      event.preventDefault();
      event.stopPropagation();
      last.focus();
    } else if (!event.shiftKey && (active === last || !box.contains(active))) {
      event.preventDefault();
      event.stopPropagation();
      first.focus();
    }
    return;
  }
  event.preventDefault();
  event.stopPropagation();
}

function openModal(html) {
  els.modal.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true">${html}</div>`;
  els.modal.hidden = false;
}

function closeModal() {
  els.modal.hidden = true;
  els.modal.innerHTML = "";
}

function toast(message) {
  els.toast.textContent = message;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.hidden = true;
  }, 3400);
}

function downloadText(filename, text, type = "application/json") {
  const blob = new Blob([text], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

function currentProgressBundle() {
  const theme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  return collectProgress(store, { srs: getReviseStore(), theme, examVersion: currentExamVersion() });
}

async function exportStudyProgress({ plain = false } = {}) {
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

function promptImportProgress() {
  els.editsMenu.hidden = true;
  els.progressFile?.click();
}

function applyImportedPrefs(prefs) {
  if (!prefs) return;
  if (prefs.theme === "dark" || prefs.theme === "light") applyTheme(prefs.theme);
  if (prefs.viewMode === "map" || prefs.viewMode === "outline") state.viewMode = prefs.viewMode;
  if (typeof prefs.autoFold === "boolean") state.autoFold = prefs.autoFold;
  if (prefs.examVersion === "701" || prefs.examVersion === "801") applyImportedExamVersion(prefs.examVersion);
  syncAutoFoldButtons();
  updateViewSwitch();
  if (!state.index || state.mode === "revise" || state.mode === "glossary") return;
  syncSurface();
}

/** One dialog for Replace / Merge / Cancel. Resolves "replace", "merge", or null. */
function askImportMode() {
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

async function importStudyProgressFile(file) {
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
    if (replace) discardPersonalNoteDraft();
    else flushPersonalNote();
    const incoming = await readProgressPayload(text, state.key);
    const merged = mergeProgress(currentProgressBundle(), incoming, { replace });
    writeProgress(store, merged);
    applyImportedPrefs(merged.prefs);
    reloadReviseFromStorage();
    rebuildSearchIndex();
    refreshDueBadge();
    paintInboxBadge();
    if (inboxOpen) renderInbox();
    if (state.index) renderPanel();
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

function noteProgressTouched() {
  gistSync?.scheduleAutoSync();
}

function ensureGistSync() {
  if (gistSync) return gistSync;
  gistSync = createGistSyncController({
    storage: store,
    getKey: () => state.key,
    collect: () => {
      flushPersonalNote({ touch: false });
      return currentProgressBundle();
    },
    applyBundle: (bundle) => applySyncedBundle(bundle),
    onStatus: () => paintGistSync(),
  });
  return gistSync;
}

function applySyncedBundle(bundle) {
  writeProgress(store, bundle);
  applyImportedPrefs(bundle.prefs);
  adoptExternalProgress();
  rebuildSearchIndex();
  refreshDueBadge();
  paintInboxBadge();
  if (inboxOpen) renderInbox();
  if (state.index && state.selected) renderPanel();
}

function paintGistSync() {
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

function gistWhenLabel(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  try {
    return `Last sync ${d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}`;
  } catch {
    return `Last sync ${String(iso).slice(0, 16).replace("T", " ")}`;
  }
}

function openGistSyncDialog() {
  els.editsMenu.hidden = true;
  closeUtilMenu();
  const view = ensureGistSync().view();
  openModal(`<h2>Cloud sync</h2>${renderGistSyncSection(view, { heading: false })}<div class="row-actions"><button type="button" data-act="modal-close">Close</button></div>`);
}

async function onGistAction(target) {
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

function onGistChange(e) {
  const input = e.target;
  if (!input?.matches?.("[data-gist=auto]")) return;
  ensureGistSync().setAutoSync(input.checked);
}

function onGlossaryClick(e) {
  const back = e.target.closest("[data-act=glossary-back]");
  if (back) {
    e.preventDefault();
    leaveGlossary();
    return;
  }
  const home = e.target.closest("[data-act=glossary-home]");
  if (home) {
    e.preventDefault();
    leaveGlossary();
    return;
  }
  const letter = e.target.closest(".gloss-jump-link");
  if (letter && els.glossary.contains(letter)) {
    e.preventDefault();
    const L = letter.dataset.letter;
    const list = els.glossary.querySelector(".gloss-list");
    list?._fillLetter?.(L);
    const id = L === "#" ? "gloss-letter-num" : "gloss-letter-" + L;
    els.glossary.querySelector("#" + CSS.escape(id))?.scrollIntoView({ block: "start" });
    return;
  }
  const topic = e.target.closest("[data-act=open-topic]");
  if (topic && els.glossary.contains(topic)) {
    e.preventDefault();
    openTopicFromGlossary(topic.dataset.id);
  }
}

function onPanelClick(e) {
  const btn = e.target.closest("[data-act]");
  if (!btn || !els.panel.contains(btn)) return;
  const act = btn.dataset.act;
  if (act === "open") select(btn.dataset.id, { toggle: true });
  else if (act === "open-ref") openNode(btn.dataset.id, { push: true });
  else if (act === "open-glossary") openGlossary({ push: true });
  else if (act === "bookmark") toggleBookmark(state.selected);
  else if (act === "revise-branch") {
    const id = state.selected;
    const subject = subjectOfNode(state.index, state.subjects, id);
    if (subject) {
      openRevise({
        push: true,
        branchId: subject.rootId,
        sectionId: id === subject.rootId ? null : id,
      });
    }
  } else if (act === "close-panel") {
    clearSelection({ push: true });
  } else if (act === "toggle-more") {
    e.stopPropagation();
    toggleMoreMenu(btn);
  } else if (act === "rail-toggle") {
    setRailCollapsed(!isRailCollapsed());
    requestAnimationFrame(updateRailCurrent);
  } else if (act === "jump") {
    const target = document.getElementById(btn.dataset.target);
    if (target && els.panel) {
      const sticky = els.panel.querySelector(".panel-top")?.getBoundingClientRect().height || 0;
      const y = target.getBoundingClientRect().top - els.panel.getBoundingClientRect().top + els.panel.scrollTop - sticky - 8;
      els.panel.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
      requestAnimationFrame(updateRailCurrent);
    }
  } else if (act === "wording") {
    state.showOriginal = !state.showOriginal;
    const node = state.index.byId.get(state.selected);
    const box = $("your-notes-body");
    if (box && node) box.innerHTML = renderYourNotes(node, state.showOriginal);
    applyAbbrs();
    btn.setAttribute("aria-pressed", state.showOriginal ? "true" : "false");
    btn.textContent = state.showOriginal ? SHOW_TIDIED : SHOW_ORIGINAL;
  } else if (act === "depth") {
    state.depthOpen = !state.depthOpen;
    const box = $("depth-body");
    const node = state.index.byId.get(state.selected);
    if (state.depthOpen && box && node && !box.dataset.ready) {
      box.innerHTML = renderDepth(node);
      box.dataset.ready = "1";
      applyAbbrs();
    }
    if (box) box.hidden = !state.depthOpen;
    btn.setAttribute("aria-expanded", state.depthOpen ? "true" : "false");
    btn.textContent = state.depthOpen ? "Hide depth" : "More depth";
  } else if (act === "edit") {
    state.editing = true;
    renderPanel();
  } else if (act === "cancel-edit") {
    state.editing = false;
    renderPanel();
  } else if (act === "save") saveForm();
  else if (act === "add") addSubtopic();
  else if (act === "move") openMove();
  else if (act === "delete") deleteSelected();
  else if (act === "filter-doc") {
    state.doc = btn.dataset.doc;
    state.filter = idsPassingDocFilter(state.index, state.doc);
    els.docFilter.value = state.doc;
    draw();
    if (searchIsActive()) runSearch({ focus: false });
  }
}

function onModalClick(e) {
  if (e.target === els.modal) {
    closeModal();
    return;
  }
  const btn = e.target.closest("[data-act]");
  if (!btn) return;
  const act = btn.dataset.act;
  if (act === "modal-close") closeModal();
  else if (act === "confirm-delete") confirmDelete();
  else if (act === "confirm-discard") confirmDiscard();
  else if (act === "confirm-import") confirmImport();
  else if (act === "move-to") moveTo(btn.dataset.id);
}

function wireCamera() {
  const active = new Map();
  let gesture = null;
  let lastTap = { id: null, t: 0 };

  els.viewport.addEventListener("pointerdown", (e) => {
    if (e.button != null && e.button !== 0) return;
    const node = e.target.closest?.(".node");
    active.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (active.size === 1) {
      gesture = {
        type: "pan",
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        camx: state.cam.x,
        camy: state.cam.y,
        moved: false,
        nodeId: node?.dataset.id || null,
      };
    }
  });
  els.viewport.addEventListener("pointermove", (e) => {
    if (!active.has(e.pointerId)) return;
    active.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (active.size >= 2) {
      const pts = [...active.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      const rect = els.viewport.getBoundingClientRect();
      const mid = {
        x: (pts[0].x + pts[1].x) / 2 - rect.left,
        y: (pts[0].y + pts[1].y) / 2 - rect.top,
      };
      if (!gesture || gesture.type !== "pinch") {
        gesture = { type: "pinch", dist, cam: { ...state.cam }, mid };
      }
      const k = clamp(gesture.cam.k * (dist / gesture.dist), 0.08, 2.4);
      const wx = (gesture.mid.x - gesture.cam.x) / gesture.cam.k;
      const wy = (gesture.mid.y - gesture.cam.y) / gesture.cam.k;
      state.cam.k = k;
      state.cam.x = mid.x - wx * k;
      state.cam.y = mid.y - wy * k;
      state.userMoved = true;
      applyCam();
      return;
    }
    if (!gesture || gesture.type !== "pan" || gesture.id !== e.pointerId) return;
    const dx = e.clientX - gesture.x;
    const dy = e.clientY - gesture.y;
    if (!gesture.moved && Math.hypot(dx, dy) > 5) {
      gesture.moved = true;
      els.viewport.setPointerCapture(e.pointerId);
    }
    if (gesture.moved) {
      state.cam.x = gesture.camx + dx;
      state.cam.y = gesture.camy + dy;
      state.userMoved = true;
      applyCam();
    }
  });
  const end = (e) => {
    const g = gesture;
    active.delete(e.pointerId);
    if (g?.type === "pan" && g.id === e.pointerId && !g.moved && g.nodeId && active.size === 0) {
      const now = performance.now();
      if (lastTap.id === g.nodeId && now - lastTap.t < 350) {
        expandSubtree(g.nodeId);
        ensureVisible(g.nodeId);
        lastTap = { id: null, t: 0 };
      } else {
        lastTap = { id: g.nodeId, t: now };
        select(g.nodeId, { toggle: true });
      }
    }
    if (active.size === 0) gesture = null;
  };
  els.viewport.addEventListener("pointerup", end);
  els.viewport.addEventListener("pointercancel", end);
  els.nodes.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const btn = e.target.closest(".node");
    if (!btn) return;
    e.preventDefault();
    select(btn.dataset.id, { toggle: true });
  });

  els.viewport.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const rect = els.viewport.getBoundingClientRect();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      const factor = Math.exp(-dy * 0.0016);
      zoomAt(e.clientX - rect.left, e.clientY - rect.top, state.cam.k * factor);
      state.userMoved = true;
    },
    { passive: false }
  );
}


const PANEL_WIDTH_KEY = "kc-panel-width";
const PANEL_DESKTOP = "(min-width: 701px)";

function isDesktopPanel() {
  return window.matchMedia(PANEL_DESKTOP).matches;
}

function panelWidthBounds() {
  const vw = window.innerWidth;
  const min = 360;
  const max = Math.max(min, Math.min(Math.round(vw * 0.75), vw - 280));
  return { min, max };
}

function clampPanelWidth(px) {
  const { min, max } = panelWidthBounds();
  return Math.round(Math.min(max, Math.max(min, px)));
}

function defaultPanelWidth() {
  const vw = window.innerWidth;
  // 1280px matches the side-rail breakpoint in css/app.css.
  if (vw >= 1280) return clampPanelWidth(Math.max(Math.min(1040, vw * 0.75), vw * 0.68));
  return clampPanelWidth(Math.max(640, vw * 0.54));
}

function applyPanelWidth(px, { persist = false } = {}) {
  const width = clampPanelWidth(px);
  document.documentElement.style.setProperty("--panel-width", `${width}px`);
  if (els.panelResizer) {
    els.panelResizer.hidden = !isDesktopPanel();
    els.panelResizer.setAttribute("aria-valuenow", String(width));
    els.panelResizer.setAttribute("aria-valuemin", String(panelWidthBounds().min));
    els.panelResizer.setAttribute("aria-valuemax", String(panelWidthBounds().max));
  }
  if (persist) {
    try { localStorage.setItem(PANEL_WIDTH_KEY, String(width)); } catch { /* ignore */ }
  }
  return width;
}

function readStoredPanelWidth() {
  try {
    const n = Number(localStorage.getItem(PANEL_WIDTH_KEY));
    if (Number.isFinite(n) && n >= 300) return n;
  } catch { /* ignore */ }
  return null;
}

function initPanelWidth() {
  if (!isDesktopPanel()) {
    if (els.panelResizer) els.panelResizer.hidden = true;
    return;
  }
  const stored = readStoredPanelWidth();
  applyPanelWidth(stored ?? defaultPanelWidth(), { persist: false });
}

function wirePanelResize() {
  const handle = els.panelResizer;
  if (!handle) return;
  handle.setAttribute("aria-valuetext", "Notes panel width");
  initPanelWidth();

  let drag = null;
  handle.addEventListener("pointerdown", (e) => {
    if (!isDesktopPanel() || e.button) return;
    const startW = els.panel.getBoundingClientRect().width;
    drag = { x: e.clientX, w: startW, id: e.pointerId };
    handle.setPointerCapture(e.pointerId);
    document.body.classList.add("panel-resizing");
    e.preventDefault();
  });
  handle.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    // Handle is on the left edge: dragging left (smaller clientX) widens the panel.
    applyPanelWidth(drag.w + (drag.x - e.clientX));
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const width = applyPanelWidth(els.panel.getBoundingClientRect().width, { persist: true });
    drag = null;
    document.body.classList.remove("panel-resizing");
    if (!state.userMoved) fit();
    void width;
  };
  handle.addEventListener("pointerup", end);
  handle.addEventListener("pointercancel", end);
  handle.addEventListener("keydown", (e) => {
    if (!isDesktopPanel()) return;
    const step = e.shiftKey ? 48 : 16;
    const cur = els.panel.getBoundingClientRect().width;
    let next = cur;
    if (e.key === "ArrowLeft") next = cur + step;
    else if (e.key === "ArrowRight") next = cur - step;
    else if (e.key === "Home") next = panelWidthBounds().max;
    else if (e.key === "End") next = panelWidthBounds().min;
    else return;
    e.preventDefault();
    applyPanelWidth(next, { persist: true });
    if (!state.userMoved) fit();
  });
  window.addEventListener("resize", () => {
    if (!isDesktopPanel()) {
      handle.hidden = true;
      return;
    }
    const stored = readStoredPanelWidth();
    applyPanelWidth(stored ?? defaultPanelWidth());
  });
}

function isTypingTarget(el) {
  if (!el || el === document.body || el === document.documentElement) return false;
  const tag = el.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (el.isContentEditable) return true;
  return false;
}

function focusSearchFromShortcut(e) {
  if (!els.search || els.app?.hidden) return false;
  if (isReviseVisible() || isGlossaryVisible() || !els.modal.hidden) return false;
  const el = document.activeElement;
  const typing = isTypingTarget(el);
  const chord = (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k";
  const slash = e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey;
  if (!chord && !slash) return false;
  if (slash && typing) return false;
  if (chord && typing && el !== els.search) return false;
  e.preventDefault();
  els.search.focus();
  els.search.select();
  return true;
}

function treeKeysAllowed() {
  if (!state.index || els.app?.hidden) return false;
  if (state.mode !== "subject") return false;
  if (isReviseVisible() || isGlossaryVisible()) return false;
  if (!els.modal.hidden || state.editing) return false;
  const el = document.activeElement;
  if (el === els.panelResizer) return false;
  if (isTypingTarget(el)) return false;
  return true;
}

function panelKeysAllowed() {
  if (!state.index || els.app?.hidden) return false;
  if (state.mode !== "subject" && state.mode !== "overview") return false;
  if (isReviseVisible() || isGlossaryVisible()) return false;
  if (!els.modal.hidden || state.editing) return false;
  if (isTypingTarget(document.activeElement)) return false;
  return true;
}

function visibleTopicIds() {
  const root = layoutRoot();
  if (!root) return [];
  const out = [];
  const walk = (id, seen) => {
    if (!id || seen.has(id)) return;
    seen.add(id);
    out.push(id);
    const open = id === root || state.expanded.has(id);
    if (!open) return;
    for (const kid of visibleKids(id)) walk(kid, seen);
  };
  walk(root, new Set());
  return out;
}

function moveSelection(id, { push = false } = {}) {
  if (!id || !state.index?.byId.has(id)) return;
  const root = layoutRoot();
  if (state.mode === "subject" && root && id !== root && !isUnder(state.index, root, id)) return;
  state.selected = id;
  state.lastPanelId = id;
  state.editing = false;
  state.depthOpen = false;
  state.fullNotesOpen = false;
  state.showOriginal = false;
  for (const a of ancestorIds(state.index, id)) state.expanded.add(a);
  els.hint.hidden = true;
  writeRoute({ push });
  if (state.mode === "subject" && state.viewMode === "outline") state.outlineScrollTo = id;
  draw();
  renderPanel();
  if (state.viewMode !== "outline") {
    revealBranch(id);
    requestAnimationFrame(() => ensureVisible(id));
  }
  focusSelectedTopic(id);
}

function focusSelectedTopic(id) {
  if (state.viewMode === "outline") {
    els.outlineTree?.querySelector(`[data-ol-select="${cssEscape(id)}"]`)?.focus({ preventScroll: true });
    return;
  }
  nodeButtons.get(id)?.focus({ preventScroll: true });
}

function expandSelectedNode() {
  const id = state.selected;
  if (!id) return;
  const kids = visibleKids(id);
  if (!kids.length) return;
  const root = layoutRoot();
  const open = id === root || state.expanded.has(id);
  if (!open) {
    state.expanded.add(id);
    draw();
    return;
  }
  moveSelection(kids[0], { push: false });
}

function collapseSelectedNode() {
  const id = state.selected;
  if (!id) return;
  const kids = visibleKids(id);
  const root = layoutRoot();
  const open = id === root || state.expanded.has(id);
  if (id !== root && open && kids.length) {
    state.expanded.delete(id);
    draw();
    return;
  }
  const parent = state.index.byId.get(id)?.parentId;
  if (!parent || !state.index.byId.has(parent)) return;
  if (root && parent !== root && !isUnder(state.index, root, parent)) return;
  moveSelection(parent, { push: false });
}

function onTreeArrow(key) {
  const ids = visibleTopicIds();
  if (!ids.length) return;
  const idx = state.selected ? ids.indexOf(state.selected) : -1;
  if (key === "ArrowDown") {
    const next = idx < 0 ? 0 : Math.min(ids.length - 1, idx + 1);
    if (idx < 0 || next !== idx) moveSelection(ids[next], { push: false });
    return;
  }
  if (key === "ArrowUp") {
    const next = idx < 0 ? ids.length - 1 : Math.max(0, idx - 1);
    if (idx < 0 || next !== idx) moveSelection(ids[next], { push: false });
    return;
  }
  if (idx < 0) {
    moveSelection(ids[0], { push: false });
    return;
  }
  if (key === "ArrowRight") expandSelectedNode();
  else collapseSelectedNode();
}

function toggleReadingPanel() {
  if (state.selected) {
    clearSelection({ push: false });
    return;
  }
  const id = state.lastPanelId;
  if (id && state.index?.byId.has(id)) openNode(id, { push: false });
}

function paintDueBadge() {
  const n = state.dueCount || 0;
  if (!els.reviseBtn) return;
  els.reviseBtn.textContent = n > 0 ? `Revise · ${n} due` : "Revise";
  if (n > 0) els.reviseBtn.setAttribute("aria-label", `Revise, ${n} due`);
  else els.reviseBtn.removeAttribute("aria-label");
}

function refreshDueBadge({ redrawOverview = true } = {}) {
  state.dueCount = getDueCount();
  paintDueBadge();
  refreshDueNodes();
  if (state.searchFilter === "due") refreshSearchIfActive();
  if (redrawOverview && state.mode === "overview" && els.overviewGrid) {
    els.overviewGrid.dataset.key = "";
    renderOverview();
  }
}

function paintInboxBadge() {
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

function formatInboxWhen(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return "";
  try {
    return new Date(n).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

function inboxTitleMap() {
  const titles = {};
  for (const item of loadInbox(store)) {
    if (!item.linkedNodeId) continue;
    titles[item.linkedNodeId] = state.index?.byId.get(item.linkedNodeId)?.title || item.linkedNodeId;
  }
  return titles;
}

function inboxLinkHtml(id) {
  if (!id) return "";
  const node = state.index?.byId.get(id);
  if (!node) return `<span class="inbox-topic missing">${escapeHtml(id)}</span>`;
  return `<button type="button" class="inbox-topic" data-inbox="open" data-node="${escapeHtml(id)}">${escapeHtml(node.title || id)}</button>`;
}

function renderInbox() {
  const root = els.inbox;
  if (!root) return;
  const items = loadInbox(store).filter((item) => Boolean(item.archived) === inboxShowArchived);
  const selected = state.selected && state.index?.byId.get(state.selected);
  const linkRow = selected
    ? `<label class="check inbox-link"><input type="checkbox" id="inbox-link" data-node-id="${escapeHtml(selected.id)}" checked> Tag with “${escapeHtml(selected.title || selected.id)}”</label>`
    : "";
  const rows = items.map((item) => {
    const when = formatInboxWhen(item.updatedAt || item.createdAt);
    const editing = inboxEditingId === item.id;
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
    : `<p class="inbox-empty">${inboxShowArchived ? "No archived captures." : "Nothing in the inbox yet."}</p>`;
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
        <button type="button" class="sr-pill${inboxShowArchived ? " on" : ""}" data-inbox="archived" aria-pressed="${inboxShowArchived ? "true" : "false"}">Show archived</button>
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

function openInbox() {
  if (!els.inbox || els.app?.hidden) return;
  hideSearchDropdown();
  inboxOpen = true;
  inboxShowArchived = false;
  inboxEditingId = null;
  renderInbox();
  els.inbox.hidden = false;
  els.inboxBtn?.setAttribute("aria-expanded", "true");
  document.body.classList.add("inbox-open");
  $("inbox-text")?.focus();
}

function closeInbox({ focus = true } = {}) {
  inboxOpen = false;
  inboxEditingId = null;
  if (els.inbox) {
    els.inbox.hidden = true;
    els.inbox.innerHTML = "";
  }
  document.body.classList.remove("inbox-open");
  els.inboxBtn?.setAttribute("aria-expanded", "false");
  if (focus) els.inboxBtn?.focus();
}

function inboxShortcut(e) {
  if (e.key !== "n" || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat) return false;
  if (els.app?.hidden || inboxOpen || !els.modal?.hidden) return false;
  if (isTypingTarget(document.activeElement)) return false;
  e.preventDefault();
  openInbox();
  return true;
}

async function copyInboxExport() {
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

function downloadInboxExport() {
  const day = new Date().toISOString().slice(0, 10);
  downloadText(`kc-inbox-${day}.json`, inboxToJson(loadInbox(store)));
  toast("Inbox JSON downloaded.");
}

function onInboxSubmit(e) {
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
  inboxShowArchived = false;
  inboxEditingId = null;
  renderInbox();
    toast("Saved to the inbox.");
  noteProgressTouched();
  $("inbox-text")?.focus();
}

function onInboxClick(e) {
  const btn = e.target.closest("[data-inbox]");
  if (!btn || !els.inbox?.contains(btn)) return;
  const act = btn.dataset.inbox;
  if (act === "close") {
    closeInbox();
    return;
  }
  if (act === "archived") {
    inboxShowArchived = !inboxShowArchived;
    inboxEditingId = null;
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
    if (nodeId) openNode(nodeId, { push: true });
    return;
  }
  if (!id) return;
  if (act === "edit") {
    inboxEditingId = id;
    renderInbox();
    item && els.inbox.querySelector(`.inbox-item[data-id="${CSS.escape(id)}"] textarea`)?.focus();
    return;
  }
  if (act === "cancel") {
    inboxEditingId = null;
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
    inboxEditingId = null;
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
    inboxEditingId = null;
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
    if (inboxEditingId === id) inboxEditingId = null;
    paintInboxBadge();
    noteProgressTouched();
    renderInbox();
  }
}

function setUtilMenu(open) {
  if (!els.utilMenu) return;
  els.utilMenu.hidden = !open;
  els.utilToggle?.setAttribute("aria-expanded", open ? "true" : "false");
}

function closeUtilMenu() {
  setUtilMenu(false);
}

function paintSearchHint() {
  const chord = $("search-kbd-chord");
  if (!chord) return;
  const platform = navigator.platform || "";
  const ua = navigator.userAgent || "";
  const apple = /Mac|iPhone|iPad|iPod/.test(platform) || /Mac OS/.test(ua);
  chord.textContent = apple ? "⌘K" : "Ctrl K";
}

function relayoutForFonts() {
  if (!state.index || !state.key) return;
  draw();
  if (!state.userMoved) fit();
}

function wireChrome() {
  bindAbbrTooltips();
  ensureGistSync();
  initRevise({
    els: { revise: els.revise, reviseBtn: els.reviseBtn },
    getState: () => state,
    openNode,
    leaveRevise,
    toast,
    exportStudyProgress,
    promptImportProgress,
    gistSyncHtml: () => renderGistSyncSection(ensureGistSync().view()),
    onDueChange: () => refreshDueBadge({ redrawOverview: false }),
    onStudyDataChanged: () => {
      refreshDueBadge();
      noteProgressTouched();
    },
  });
  initGlossary({
    els: { glossary: els.glossary, glossaryBtn: els.glossaryBtn },
  });
  setGlossaryOpener(({ key, branch }) => {
    openGlossary({ slug: key ? glossarySlug(key) : null, branch: branch || null, push: true });
  });
  paintInboxBadge();
  els.inboxBtn?.addEventListener("click", () => {
    if (inboxOpen) closeInbox();
    else openInbox();
  });
  els.inbox?.addEventListener("click", onInboxClick);
  els.inbox?.addEventListener("submit", onInboxSubmit);
  els.inbox?.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    e.preventDefault();
    if (inboxEditingId) {
      inboxEditingId = null;
      renderInbox();
      return;
    }
    closeInbox();
  });
  els.reviseBtn?.addEventListener("click", () => {
    if (state.mode === "revise") {
      if (!prepareToLeaveRevise()) return;
      leaveRevise();
    } else openRevise({ push: true });
  });
  els.glossaryBtn?.addEventListener("click", () => {
    if (state.mode === "glossary" && !state.glossSlug) {
      els.glossary?.querySelector(".gloss-page")?.scrollTo?.(0, 0);
      return;
    }
    openGlossary({ push: true });
  });
  els.glossary?.addEventListener("click", onGlossaryClick);
  initRailCollapsed();
  wirePanelResize();
  els.panel.addEventListener("scroll", updateRailCurrent, { passive: true });
  els.panel.addEventListener("click", onPanelClick);
  document.addEventListener("click", onDiagramClick);
  $("diagram-lightbox")?.addEventListener("click", onDiagramLightboxClick);
  document.addEventListener("keydown", onDiagramLightboxKey, true);
  els.panel.addEventListener("input", onPersonalNoteInput);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushPersonalNote();
  });
  window.addEventListener("pagehide", () => flushPersonalNote());
  els.panel.addEventListener("click", onAppLinkClick);
  document.addEventListener("click", (e) => {
    const wrap = els.panel?.querySelector(".panel-more");
    if (!wrap || wrap.contains(e.target)) return;
    closeMoreMenu();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeMoreMenu();
  });
  window.addEventListener("resize", () => {
    syncPanelStickyHeight();
    syncPhoneReaderChrome();
  });
  els.breadcrumb?.addEventListener("click", onBreadcrumbClick);
  els.subjectSwitch?.addEventListener("change", onSubjectSwitch);
  window.addEventListener("popstate", (e) => {
    if (!state.index) return;
    const restore = e.state?.kcRestore || null;
    applyRoute({ fitMap: !restore, restore });
  });
  els.panel.addEventListener("toggle", (e) => {
    const det = e.target.closest?.("details.full-notes");
    if (!det || !els.panel.contains(det)) return;
    state.fullNotesOpen = det.open;
    if (det.open) {
      const node = state.index.byId.get(state.selected);
      if (node) fillFullNotes(node);
    }
  }, true);
  els.modal.addEventListener("click", onModalClick);
  els.search.addEventListener("input", () => {
    state.query = els.search.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => runSearch(), 140);
  });
  els.search.addEventListener("focus", () => {
    renderSearchDropdown();
  });
  els.search.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && els.searchResults && !els.searchResults.hidden) {
      e.stopPropagation();
      e.preventDefault();
      hideSearchDropdown();
      return;
    }
    const list = visibleDropdownHits();
    if (!list.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const dir = e.key === "ArrowDown" ? 1 : -1;
      state.hitCursor = (state.hitCursor + dir + list.length) % list.length;
      renderSearchDropdown();
      els.searchResults.hidden = false;
      els.searchResults.querySelector(".sr-item.active")?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") {
      e.preventDefault();
      const hit = list[state.hitCursor] || list[0];
      if (hit?.id) {
        openNode(hit.id, { push: true });
        if (state.hits.length) markCurrentHit();
      }
      hideSearchDropdown();
    }
  });
  els.searchResults?.addEventListener("mousedown", (e) => {
    if (e.target.closest(".sr-pill, .sr-item")) e.preventDefault();
  });
  els.searchResults?.addEventListener("click", (e) => {
    const pill = e.target.closest?.("[data-sr-filter]");
    if (pill) {
      state.searchFilter = pill.dataset.srFilter || "all";
      runSearch({ focus: false });
      if (els.searchResults) els.searchResults.hidden = false;
      return;
    }
    const btn = e.target.closest?.(".sr-item");
    if (!btn) return;
    const idx = Number(btn.dataset.srIndex);
    const id = btn.dataset.srId;
    if (!Number.isNaN(idx)) state.hitCursor = idx;
    if (id) {
      openNode(id, { push: true });
      if (state.hits.length) markCurrentHit();
    }
    hideSearchDropdown();
  });
  $("match-prev").addEventListener("click", () => stepHit(-1));
  $("match-next").addEventListener("click", () => stepHit(1));
  els.docFilter.addEventListener("change", () => {
    state.doc = els.docFilter.value;
    state.filter = idsPassingDocFilter(state.index, state.doc);
    draw();
    if (searchIsActive()) runSearch({ focus: false });
    else fit();
  });
  $("source-empty-clear")?.addEventListener("click", () => clearSourceFilter());
  $("expand-all").addEventListener("click", expandAll);
  $("collapse-all").addEventListener("click", collapseAll);
  $("outline-expand")?.addEventListener("click", expandAll);
  $("outline-collapse")?.addEventListener("click", collapseAll);
  $("autofold-btn")?.addEventListener("click", () => setAutoFold(!state.autoFold));
  $("outline-autofold")?.addEventListener("click", () => setAutoFold(!state.autoFold));
  els.viewMap?.addEventListener("click", () => setViewMode("map"));
  els.viewOutline?.addEventListener("click", () => setViewMode("outline"));
  els.overviewGrid?.addEventListener("click", onOverviewClick);
  els.outlineView?.addEventListener("click", onOutlineClick);
  syncAutoFoldButtons();
  updateViewSwitch();
  $("zoom-in").addEventListener("click", () => {
    const r = els.viewport.getBoundingClientRect();
    zoomAt(r.width / 2, r.height / 2, state.cam.k * 1.15);
  });
  $("zoom-out").addEventListener("click", () => {
    const r = els.viewport.getBoundingClientRect();
    zoomAt(r.width / 2, r.height / 2, state.cam.k / 1.15);
  });
  $("fit").addEventListener("click", () => {
    state.userMoved = false;
    fit();
  });
  els.editsBtn.addEventListener("click", () => {
    const n = editCount(state.edits);
    const orphans = orphanIds(state.index);
    els.editsMenu.innerHTML = `
      <p>${n ? `${n} change${n === 1 ? "" : "s"} on this device` : "No edits on this device yet"}.</p>
      ${state.editsUnreadable ? `<p class="banner">Saved edits could not be decrypted with this passphrase. Discard them to start again.</p>` : ""}
      ${orphans.length ? `<p class="muted">${orphans.length} topic${orphans.length === 1 ? "" : "s"} with a missing parent.</p>` : ""}
      <button type="button" id="export-edits">Export edits</button>
      <button type="button" id="import-edits">Import edits</button>
      <button type="button" id="discard-edits" ${n || state.editsUnreadable ? "" : "disabled"}>Discard edits</button>
      <p class="muted">Export writes plaintext JSON so you can merge it into the master notes. It is not encrypted.</p>
      <hr class="menu-rule">
      <p class="menu-label">Study progress</p>
      <button type="button" id="export-progress">Export progress</button>
      <button type="button" id="export-progress-plain">Export plain JSON</button>
      <button type="button" id="import-progress">Import progress</button>
      <button type="button" id="open-gist-sync">Cloud sync…</button>
      <p class="muted">Encrypted export uses this unlock. Plain JSON is readable by anyone with the file. Personal notes and quick captures are included.</p>`;
    els.editsMenu.hidden = !els.editsMenu.hidden;
    if (!els.editsMenu.hidden) closeUtilMenu();
    $("export-edits").onclick = exportEdits;
    $("import-edits").onclick = openImport;
    $("discard-edits").onclick = discardEdits;
    $("export-progress").onclick = () => exportStudyProgress({ plain: false });
    $("export-progress-plain").onclick = () => exportStudyProgress({ plain: true });
    $("import-progress").onclick = () => promptImportProgress();
    $("open-gist-sync").onclick = () => openGistSyncDialog();
  });
  els.progressFile?.addEventListener("change", () => {
    const file = els.progressFile.files?.[0];
    els.progressFile.value = "";
    if (file) importStudyProgressFile(file);
  });
  els.gistStatus?.addEventListener("click", () => {
    const view = ensureGistSync().view();
    if (view.phase === "error") openGistSyncDialog();
    else ensureGistSync().syncNow();
  });
  document.addEventListener("click", (e) => {
    const btn = e.target.closest?.("[data-gist]");
    if (!btn || btn.dataset.gist === "auto") return;
    e.preventDefault();
    onGistAction(btn);
  });
  document.addEventListener("change", onGistChange);
  els.utilToggle?.addEventListener("click", () => {
    const open = Boolean(els.utilMenu?.hidden);
    setUtilMenu(open);
    if (open) els.editsMenu.hidden = true;
  });
  document.addEventListener("click", (e) => {
    if (els.utilMenu && !els.utilMenu.hidden && !e.target.closest("#util-menu, #util-toggle")) {
      closeUtilMenu();
    }
    if (!els.editsMenu.hidden && !e.target.closest("#edits-menu") && e.target !== els.editsBtn) {
      els.editsMenu.hidden = true;
    }
    if (els.searchResults && !els.searchResults.hidden && !e.target.closest(".search-wrap, .sr-pill, .sr-item")) {
      hideSearchDropdown();
    }
  });
  $("util-export-progress")?.addEventListener("click", () => {
    closeUtilMenu();
    exportStudyProgress({ plain: false });
  });
  $("util-import-progress")?.addEventListener("click", () => {
    closeUtilMenu();
    promptImportProgress();
  });
  els.lockBtn.addEventListener("click", lock);
  document.addEventListener("keydown", (e) => {
    if (focusSearchFromShortcut(e)) return;
    if (inboxShortcut(e)) return;
    const typing = isTypingTarget(document.activeElement);
    if (e.key === "Escape") {
      if (inboxOpen) {
        closeInbox();
        return;
      }
      if (!els.modal.hidden) closeModal();
      else if (els.utilMenu && !els.utilMenu.hidden) {
        closeUtilMenu();
        els.utilToggle?.focus();
      } else if (state.editing) {
        state.editing = false;
        renderPanel();
      } else if (state.selected) {
        clearSelection({ push: true });
      } else if (els.search.value) {
        els.search.value = "";
        state.query = "";
        runSearch({ focus: false });
      }
    } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && state.editing) {
      saveForm();
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowRight") {
      if (e.defaultPrevented || !treeKeysAllowed()) return;
      e.preventDefault();
      onTreeArrow(e.key);
    } else if ((e.key === "[" || e.key === "]") && !e.metaKey && !e.ctrlKey && !e.altKey) {
      if (!panelKeysAllowed()) return;
      e.preventDefault();
      toggleReadingPanel();
    } else if (!typing && e.key === "+" ) {
      const r = els.viewport.getBoundingClientRect();
      zoomAt(r.width / 2, r.height / 2, state.cam.k * 1.15);
    } else if (!typing && e.key === "-" ) {
      const r = els.viewport.getBoundingClientRect();
      zoomAt(r.width / 2, r.height / 2, state.cam.k / 1.15);
    }
  });
  window.addEventListener("resize", () => {
    if (!state.userMoved) fit();
  });
}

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
  gistSync?.clearMemoryToken();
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

// Scrollable tables: only a table wider than its column becomes a keyboard
// tab stop, so it can be scrolled with the arrow keys.
function tableName(wrap, n) {
  const head = [...wrap.querySelectorAll("thead th")].map((c) => c.textContent.trim()).filter(Boolean).slice(0, 3);
  return head.length ? `Table ${n}: ${head.join(", ")}` : `Table ${n}`;
}
function markScrollableTables() {
  const counts = new Map();
  for (const wrap of document.querySelectorAll(".table-wrap, .rev-table-wrap")) {
    const scope = wrap.closest("#panel, #revise, #glossary, #inbox, #modal") || document.body;
    const n = (counts.get(scope) || 0) + 1;
    counts.set(scope, n);
    const scrolls = wrap.scrollWidth > wrap.clientWidth + 2;
    const label = tableName(wrap, n) + (scrolls ? ", scrolls sideways" : "");
    if (wrap.getAttribute("aria-label") !== label) wrap.setAttribute("aria-label", label);
    if (scrolls) {
      if (wrap.getAttribute("tabindex") !== "0") wrap.setAttribute("tabindex", "0");
    } else if (wrap.hasAttribute("tabindex")) {
      wrap.removeAttribute("tabindex");
    }
  }
}
let tableMarkTimer = 0;
function scheduleTableMark() {
  clearTimeout(tableMarkTimer);
  tableMarkTimer = setTimeout(markScrollableTables, 150);
}
if (typeof MutationObserver === "function") {
  new MutationObserver(scheduleTableMark).observe(document.body, { childList: true, subtree: true });
}
window.addEventListener("resize", scheduleTableMark);

if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}
