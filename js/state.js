// Shared application state, DOM references, mutable UI flags, and the
// cross-module dispatch table (`app`).
//
// Layering rule: this module imports only standalone utility modules
// (`crypto.js`, `model.js`, `progress.js`, `sealed-storage.js`) and never a
// feature module. Feature modules import from `state.js` and utility modules;
// cross-feature calls go through `app.*`, which `main.js` populates at boot.

import { DEFAULT_ITERATIONS } from "./crypto.js";
import { emptyEdits } from "./model.js";
import { AUTOFOLD_KEY, VIEW_MODE_KEY } from "./progress.js";
import { createSealedStorage } from "./sealed-storage.js";

export const PALETTE = [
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

export const LOCK_FLAG = "kc-locked";
export const DATA_BASE = new URL("../data/", import.meta.url);
export const NOTE_SAVE_MS = 400;
export const PHONE_READER = "(max-width: 700px)";
export const PANEL_WIDTH_KEY = "kc-panel-width";
export const PANEL_DESKTOP = "(min-width: 701px)";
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

export function readViewMode() {
  try {
    const v = localStorage.getItem(VIEW_MODE_KEY);
    if (v === "map" || v === "outline") return v;
  } catch { /* ignore */ }
  return "map";
}

export function readAutoFold() {
  try {
    const v = localStorage.getItem(AUTOFOLD_KEY);
    if (v === "0" || v === "false" || v === "off") return false;
  } catch { /* ignore */ }
  return true;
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

export const cardScopeCache = new Map();
export const nodeButtons = new Map();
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
};
