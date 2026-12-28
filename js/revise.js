/**
 * Revision / quiz UI. Card text stays in memory after unlock.
 * Scheduling writes only ids and SM-2 fields to localStorage.
 */
import { loadStore, isDue } from "./schedule.js";
import { clearPbqCache } from "./pbq.js";
import { clearLensesCache } from "./lenses.js";
import { clearMcqCache } from "./mcq.js";
import { readActiveLensId, writeActiveLensId } from "./study-metrics.js";
import { R, reviseApi } from "./revise-state.js";
import { domainFilterHtml, examVersionControl, extraSectionNote, faceHtml, formatPct, readinessPhrase, render, renderHub, renderProgressBlocks, renderStudy, renderSummary, revTabs, row, scopeLabel, table } from "./revise-ui.js";
import { appState, applyGrade, currentCatalog, cyberSelected, cyberSubject, doReset, everyCard, markCurrentIntroduced, onChange, onClick, onInput, onKey, persistScope, readExamVersion, restoreScope, reveal, sectionOptions, startDueSession, startSession, writeExamVersion } from "./revise-session.js";
import { clearMockHistory, confirmLeaveMock, ensureDrillTimer, ensureMockSaved, ensureMockTimer, finishMock, formatClock, formatDuration, formatWhen, gradeMock, mockDomainStats, mockItem, mockScore, mockTopicStats, onMockKey, renderMock, renderMockAttempt, renderMockHistory, renderMockLauncher, renderMockReview, renderMockSummary, revealMock, shuffleCopy, startDrill, startMock, stepMock, stopDrillTimer, stopMockTimer, tickDrillClock, tickMockClock, toggleMockFlag } from "./revise-mock.js";
import { checkPbq, choiceLabel, currentPbq, filteredPbqs, finishPbqLoad, freshPbqRun, gradedDisabled, movePbqItem, nextPbq, openPbq, pbqKicker, pbqPickRow, pbqSelect, pbqStatusText, pbqSvgHtml, renderPbq, renderPbqConfig, renderPbqHub, renderPbqMatch, renderPbqOrder, renderPbqRelated, renderPbqSelect, responseForPbq, retryPbq, safeStorage, selectHint } from "./revise-pbq.js";
import { beginDrill, cardsForNodeIds, chosenLens, currentReadiness, finishLensLoad, formatWeight, lensNodeIds, lensSwitcher, nodeStatusLabel, openPbqFromReadiness, readinessShell, readyPct, renderDomainCard, renderNodeChips, renderObjectiveDetail, renderObjectiveTile, renderPbqChips, renderReadinessHub, renderReadinessReport, renderWeakestObjectives, startObjectiveDrill, startWeakSpotDrill, tileMeta, weakestCallout } from "./revise-readiness.js";
import { ensureExamTimer, finishExam, finishMcqLoad, onExamClick, onExamKey, renderExamHub, renderExamReport, renderExamSession, stopExamTimer, tickExamClock } from "./revise-exam.js";

export function initRevise(nextHooks) {
  R.hooks = nextHooks;
  if (R.bound || !R.hooks?.els?.revise) return;
  R.bound = true;
  const root = R.hooks.els.revise;
  root.addEventListener("click", reviseApi.onClick);
  root.addEventListener("change", reviseApi.onChange);
  root.addEventListener("input", reviseApi.onInput);
  document.addEventListener("keydown", reviseApi.onKey);
}

export function showRevise({ keepScope = false } = {}) {
  if (!R.hooks) return;
  R.store = loadStore();
  if (!keepScope) reviseApi.restoreScope();
  const sticky = R.view === "study" || R.view === "summary" || R.view === "mock" || R.view === "mock-summary" || R.view === "mock-review" || R.view === "pbq" || R.view === "exam" || R.view === "exam-report";
  if (!sticky) R.view = "hub";
  const el = R.hooks.els.revise;
  el.hidden = false;
  document.body.classList.add("revise-open");
  R.hooks.els.reviseBtn?.classList.add("active");
  R.hooks.els.reviseBtn?.setAttribute("aria-current", "page");
  reviseApi.render();
}

export function hideRevise() {
  if (!R.hooks) return;
  reviseApi.stopMockTimer();
  reviseApi.stopDrillTimer();
  reviseApi.stopExamTimer?.();
  if (R.hooks.els.revise) {
    R.hooks.els.revise.innerHTML = "";
    R.hooks.els.revise.hidden = true;
  }
  document.body.classList.remove("revise-open");
  R.hooks.els.reviseBtn?.classList.remove("active");
  R.hooks.els.reviseBtn?.removeAttribute("aria-current");
  R.hooks.onDueChange?.();
}

/** Drop in-memory card text (call when locking the vault). */
export function getReviseSnapshot() {
  return {
    view: R.view,
    cursor: R.cursor,
    revealed: R.revealed,
    hubTab: R.hubTab === "pbq" ? "pbq" : R.hubTab === "readiness" ? "readiness" : R.hubTab === "exam" ? "exam" : "study",
    scope: { branchIds: [...(R.scope.branchIds || [])], sectionIds: [...(R.scope.sectionIds || [])], domainIds: [...(R.scope.domainIds || [])], mode: R.scope.mode, examVersion: R.scope.examVersion === "701" ? "701" : "801" },
  };
}

export function restoreRevise(snap) {
  if (!snap) return;
  if (snap.scope) R.scope = { ...R.scope, ...snap.scope };
  if (snap.hubTab === "pbq" || snap.hubTab === "study" || snap.hubTab === "readiness" || snap.hubTab === "exam") R.hubTab = snap.hubTab;
  R.view = snap.view || R.view;
  R.cursor = Number.isFinite(snap.cursor) ? snap.cursor : R.cursor;
  R.revealed = !!snap.revealed;
  reviseApi.render();
}

export function getReviseStore() {
  return R.store || loadStore();
}

export function currentExamVersion() {
  return reviseApi.readExamVersion();
}

export function applyImportedExamVersion(ver) {
  reviseApi.writeExamVersion(ver === "701" ? "701" : "801");
}

/**
 * Take scheduling written by a cloud sync without leaving the current session.
 * The hub redraws so due counts, notes-backed readiness, and the sync panel match.
 * An open study or mock session keeps its place.
 */
export function adoptExternalProgress() {
  R.store = loadStore();
  R.lensChoice = readActiveLensId(safeStorage()) || null;
  if (!R.hooks || !isReviseVisible()) return;
  if (R.view === "study" || R.view === "mock" || R.view === "mock-review" || R.view === "exam") return;
  const active = typeof document !== "undefined" ? document.activeElement : null;
  if (active && R.hooks.els.revise.contains(active) && active.closest("[data-gist-root], .gist-token, .gist-id")) return;
  reviseApi.render();
}

/** Reload scheduling after a progress import and return to the Revise hub. */
export function reloadReviseFromStorage() {
  R.store = loadStore();
  R.lensChoice = readActiveLensId(safeStorage()) || null;
  if (!R.hooks || !isReviseVisible()) return;
  reviseApi.restoreScope();
  reviseApi.stopMockTimer();
  reviseApi.stopDrillTimer();
  reviseApi.stopExamTimer?.();
  R.mock = null;
  R.exam = null;
  R.readyFocus = null;
  R.view = "hub";
  R.queue = [];
  R.session = null;
  R.revealed = false;
  R.cursor = 0;
  reviseApi.render();
}

export function clearReviseSession() {
  reviseApi.stopMockTimer();
  reviseApi.stopDrillTimer();
  reviseApi.stopExamTimer?.();
  R.mock = null;
  R.view = "hub";
  R.hubTab = "study";
  R.queue = [];
  R.session = null;
  R.revealed = false;
  R.cursor = 0;
  R.pbqEpoch += 1;
  R.pbqPack = null;
  R.pbqLoading = false;
  R.pbqRun = null;
  R.pbqTrack = null;
  clearPbqCache();
  R.lensEpoch += 1;
  R.lensPack = null;
  R.lensLoading = false;
  R.lensChoice = null;
  R.readyFocus = null;
  clearLensesCache();
  R.mcqEpoch += 1;
  R.mcqPack = null;
  R.mcqLoading = false;
  R.exam = null;
  R.examTrack = "sy0-801";
  R.examDomain = "all";
  R.examReviewFilter = "missed-flagged";
  clearMcqCache();
  hideRevise();
}

/**
 * Open Revise already filtered to a subject or a branch inside it.
 * `dueOnly` starts a session of cards that are due across the compendium.
 */
export function openReviseForScope({ branchId, sectionId, dueOnly = false } = {}) {
  if (!R.hooks) return;
  R.store = loadStore();
  reviseApi.restoreScope();
  if (branchId) {
    R.scope.branchIds = [branchId];
    R.scope.sectionIds = sectionId ? [sectionId] : [];
    R.scope.domainIds = [];
    reviseApi.persistScope();
  }
  reviseApi.stopMockTimer();
  reviseApi.stopExamTimer?.();
  R.mock = null;
  R.exam = null;
  R.hubTab = "study";
  if (dueOnly) {
    reviseApi.startDueSession();
    return;
  }
  R.view = "hub";
  R.revealed = false;
  R.queue = [];
  R.session = null;
  R.cursor = 0;
  reviseApi.render();
}

/** Open Revise directly on the Readiness tab, optionally focusing a lens or objective. */
export function openReviseReadiness({ examVersion = null, lensId = null, objectiveId = null } = {}) {
  if (!R.hooks) return;
  R.store = loadStore();
  reviseApi.restoreScope();
  reviseApi.stopMockTimer();
  reviseApi.stopDrillTimer();
  reviseApi.stopExamTimer?.();
  R.mock = null;
  R.exam = null;
  if (examVersion === "701" || examVersion === "801") {
    R.scope.examVersion = examVersion;
  } else if (!lensId && !R.lensChoice) {
    R.scope.examVersion = R.scope.examVersion === "701" ? "701" : "801";
  }
  const st = R.hooks.getState?.();
  if (!R.lensPack && st?.lensPack) R.lensPack = st.lensPack;
  if (!R.pbqPack && st?.pbqPack) R.pbqPack = st.pbqPack;
  if (lensId) {
    R.lensChoice = lensId;
    writeActiveLensId(reviseApi.safeStorage(), lensId);
    R.hooks.onLensChange?.(lensId);
  } else {
    R.lensChoice = R.lensChoice || readActiveLensId(safeStorage()) || null;
  }
  R.readyFocus = objectiveId || null;
  R.hubTab = "readiness";
  R.view = "hub";
  reviseApi.persistScope();
  reviseApi.render();
  if (objectiveId && typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => {
      R.hooks?.els?.revise?.querySelector(".ready-detail")?.scrollIntoView({ block: "nearest" });
    });
  }
}

/** Open Revise directly into a specific PBQ scenario (loading the pack if needed). */
export function openRevisePbq(pbqId) {
  if (!R.hooks || !pbqId) return;
  R.store = loadStore();
  reviseApi.stopMockTimer();
  reviseApi.stopDrillTimer();
  reviseApi.stopExamTimer?.();
  R.mock = null;
  R.exam = null;
  R.hubTab = "pbq";
  const st = R.hooks.getState?.();
  if (!R.pbqPack && st?.pbqPack) R.pbqPack = st.pbqPack;
  if ((R.pbqPack?.scenarios || []).some((item) => item.id === pbqId)) {
    reviseApi.openPbq(pbqId);
    return;
  }
  void reviseApi.openPbqFromReadiness(pbqId);
}

/** How many loaded cards are due today, across every branch and card kind. */
export function getDueCount(now = Date.now()) {
  if (!R.hooks?.getState) return 0;
  const st = R.hooks.getState();
  if (!st?.index) return 0;
  const saved = loadStore();
  let n = 0;
  for (const card of reviseApi.everyCard(st)) {
    if (isDue(saved.cards?.[card.id], now)) n += 1;
  }
  return n;
}

export function isReviseVisible() {
  return Boolean(R.hooks?.els?.revise) && !R.hooks.els.revise.hidden;
}

/** Ask before discarding an in-progress mock. Returns false if the user cancels. */
export function prepareToLeaveRevise() {
  return reviseApi.confirmLeaveMock();
}

Object.assign(reviseApi, {
  adoptExternalProgress, appState, applyGrade, applyImportedExamVersion, beginDrill,
  cardsForNodeIds, checkPbq, choiceLabel, chosenLens, clearMockHistory, clearReviseSession,
  confirmLeaveMock, currentCatalog, currentExamVersion, currentPbq, currentReadiness,
  cyberSelected, cyberSubject, doReset, domainFilterHtml, ensureDrillTimer, ensureMockSaved,
  ensureMockTimer, everyCard, examVersionControl, extraSectionNote, faceHtml, filteredPbqs,
  finishLensLoad, finishMock, finishPbqLoad, formatClock, formatDuration, formatPct, formatWeight,
  formatWhen, freshPbqRun, getDueCount, getReviseSnapshot, getReviseStore, gradeMock,
  gradedDisabled, hideRevise, initRevise, isReviseVisible, lensNodeIds, lensSwitcher,
  markCurrentIntroduced, mockDomainStats, mockItem, mockScore, mockTopicStats, movePbqItem,
  nextPbq, nodeStatusLabel, onChange, onClick, onInput, onKey, onMockKey, openPbq,
  openPbqFromReadiness, openReviseForScope, openRevisePbq, openReviseReadiness, pbqKicker, pbqPickRow, pbqSelect, pbqStatusText,
  pbqSvgHtml, persistScope, prepareToLeaveRevise, readExamVersion, readinessPhrase,
  readinessShell, readyPct, reloadReviseFromStorage, render, renderDomainCard, renderHub,
  renderMock, renderMockAttempt, renderMockHistory, renderMockLauncher, renderMockReview,
  renderMockSummary, renderNodeChips, renderObjectiveDetail, renderObjectiveTile, renderPbq,
  renderPbqChips, renderPbqConfig, renderPbqHub, renderPbqMatch, renderPbqOrder, renderPbqRelated,
  renderPbqSelect, renderProgressBlocks, renderReadinessHub, renderReadinessReport, renderStudy,
  renderSummary, renderWeakestObjectives, responseForPbq, restoreRevise, restoreScope, retryPbq,
  revTabs, reveal, revealMock, row, safeStorage, scopeLabel, sectionOptions, selectHint,
  showRevise, shuffleCopy, startDrill, startDueSession, startMock, startObjectiveDrill,
  startSession, startWeakSpotDrill, stepMock, stopDrillTimer, stopMockTimer, table,
  tickDrillClock, tickMockClock, tileMeta, toggleMockFlag, weakestCallout, writeExamVersion,
  ensureExamTimer, finishExam, finishMcqLoad, onExamClick, onExamKey,
  renderExamHub, renderExamReport, renderExamSession, stopExamTimer, tickExamClock,
});
