// Shared application state, DOM references, mutable UI flags, and the
// cross-module dispatch table (`app`).
//
// Layering rule: this module imports only standalone utility modules
// (`crypto.js`, `model.js`, `progress.js`, `sealed-storage.js`) and never a
// feature module. Feature modules import from `state.js` and utility modules;
// cross-feature calls go through `app.*`, which `main.js` populates at boot.

import { DEFAULT_ITERATIONS } from "./crypto.js";
import { emptyEdits } from "./model.js";
import { createSealedStorage } from "./sealed-storage.js";

export const PALETTE = [
  "#38bdf8",
  "#34d399",
  "#fbbf24",
  "#a78bfa",
  "#f472b6",
  "#2dd4bf",
  "#fb923c",
  "#60a5fa",
  "#4ade80",
  "#facc15",
  "#818cf8",
  "#22d3ee",
  "#f87171",
  "#a3e635",
];

export const LOCK_FLAG = "kc-locked";
export const DATA_BASE = new URL("../data/", import.meta.url);
export const NOTE_SAVE_MS = 400;
export const PHONE_READER = "(max-width: 700px)";
export const SIDEBAR_KEY = "kc.sidebar.v1";
export const LETTER_TITLE_RE = /^(?:glossary|course 1)\s+[–-]/i;

export const DOC_ORDER = {
  CS: 1, CT: 1, GC: 1, CY: 1, NM: 1, GG: 1, G1: 1, ME: 1, OV: 1, TB: 1,
};

// Cross-module call table populated by `main.js` before startup work runs.
export const app = {};

// Personal notes and inbox captures are encrypted at rest with the unlock key
// (see sealed-storage.js). Every other key passes through to localStorage.
export const store = createSealedStorage(localStorage, {
  onError: (err) => {
    console.error(err);
    app.toast?.("Could not save personal notes on this device");
  },
});

export function readSidebarCollapsed() {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === "1";
  } catch { /* ignore */ }
  return false;
}

export const $ = (id) => document.getElementById(id);

export const els = {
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
  searchTrigger: $("search-trigger"),
  palette: $("command-palette"),
  paletteClose: $("palette-close"),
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
  textSizeBtn: $("text-size-btn"),
  readingProgress: $("reading-progress"),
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
  overviewGrid: $("overview-grid"),
  outlineToggle: $("outline-toggle"),
  outlineBackdrop: $("outline-backdrop"),
  outlineView: $("outline-view"),
  outlineFilters: $("outline-filters"),
  outlineTree: $("outline-tree"),
  panel: $("panel"),
  modal: $("modal"),
  toast: $("toast"),
  zenExit: $("zen-exit-btn"),
};

export const state = {
  indexFile: null,
  key: null,
  saltB64: "",
  iterations: DEFAULT_ITERATIONS,
  baseNodes: [],
  edits: emptyEdits(),
  index: null,
  searchIndex: null,
  baseById: new Map(),
  colors: new Map(),
  expanded: new Set(),
  selected: null,
  editing: false,
  depthOpen: false,
  fullNotesOpen: false,
  showOriginal: false,
  recallMode: false,
  recallRevealedId: null,
  zenMode: false,
  sections: {},
  query: "",
  searchFilter: "all",
  dropdownHits: [],
  paletteFlat: [],
  paletteCursor: 0,
  dueNodeIds: new Set(),
  hits: [],
  hitCursor: 0,
  doc: "",
  filter: null,
  outlineFilter: "all",
  lensPack: null,
  pbqPack: null,
  mcqPack: null,
  sy0801NodeIds: new Set(),
  activeLensId: "",
  activeLensNodeIds: new Set(),
  hitAncestors: new Set(),
  mode: "overview",
  slug: null,
  focusId: null,
  subjects: [],
  nodeBranch: new Map(),
  redirects: {},
  sidebarCollapsed: readSidebarCollapsed(),
  drawerOpen: false,
  outlineScrollTo: null,
  dueCount: 0,
  lastPanelId: null,
  backlinks: new Map(),
};

export const cardScopeCache = new Map();
export const deferred = { glossary: false, search: false, timer: 0, idle: 0 };

export const ui = {
  pathKeep: null,
  recentNoted: null,
  toastTimer: 0,
  searchTimer: 0,
  noteTimer: 0,
  noteDraft: null,
  gistSync: null,
  inboxOpen: false,
  inboxShowArchived: false,
  inboxEditingId: null,
  measureCtx: null,
  routeApplying: false,
  diagramReturnFocus: null,
  tableMarkTimer: 0,
  railObserver: null,
  lastJumpMeta: null,
};
