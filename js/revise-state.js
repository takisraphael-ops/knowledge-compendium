/**
 * Shared mutable state, constants, and cross-module dispatcher for Revise.
 */

export const EXAM_VER_KEY = "kc-sy0-version-v1";

export const CARD_MODES = ["flashcards", "practice", "keypoints"];

export const PBQ_TYPE_LABEL = {
  order: "Order",
  match: "Match",
  triage: "Triage",
  select: "Select",
  config: "Config",
};

export const NODE_STATUS_LABEL = {
  due: "Due",
  lapsed: "Lapsed",
  learning: "Learning",
  mature: "Mature",
  unseen: "Unseen",
};

/** Mutable session/view state shared across the revise-* modules. */
export const R = {
  hooks: null,
  store: null,
  view: "hub",
  scope: { branchIds: [], sectionIds: [], domainIds: [], mode: "flashcards", examVersion: "801" },
  queue: [],
  cursor: 0,
  revealed: false,
  session: null,
  bound: false,
  mock: null,
  mockTimer: 0,
  drillTimer: 0,
  historyExpanded: false,
  hubTab: "study",
  pbqPack: null,
  pbqLoading: false,
  pbqEpoch: 0,
  pbqRun: null,
  pbqTrack: null,
  lensPack: null,
  lensLoading: false,
  lensEpoch: 0,
  lensChoice: null,
  readyFocus: null,
  mcqPack: null,
  mcqLoading: false,
  mcqEpoch: 0,
  exam: null,
  examTimer: 0,
  examTrack: "sy0-801",
  examDomain: "all",
  examReviewFilter: "missed-flagged",
};

/** Late-bound function bag wired by js/revise.js to keep module imports acyclic. */
export const reviseApi = {};
