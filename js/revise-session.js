import { collectCards } from "./cards.js";
import { loadStore, saveStore, review, buildQueue, setNewPerDay, markIntroduced, resetProgress, sanitizeScope, isDue } from "./schedule.js";
import { lensExamVersion } from "./readiness.js";
import { subjectOfNode } from "./route.js";
import { R, reviseApi, CARD_MODES, EXAM_VER_KEY } from "./revise-state.js";
import { readActiveLensId, writeActiveLensId } from "./study-metrics.js";

export function appState() {
  return R.hooks.getState();
}

export function restoreScope() {
  const saved = R.store?.settings?.scope;
  const st = appState();
  if (saved && (saved.branchIds?.length || saved.mode)) {
    R.scope = {
      branchIds: [...(saved.branchIds || [])],
      sectionIds: [...(saved.sectionIds || [])],
      domainIds: [...(saved.domainIds || [])],
      mode: saved.mode === "practice" || saved.mode === "keypoints" ? saved.mode : "flashcards",
      examVersion: readExamVersion(),
    };
    // Remap retired subject roots (e.g. p0/p1/p4...) into their merged subject, then drop unknown ids.
    const known = new Set((st.subjects || []).map((s) => s.rootId));
    const remapped = [];
    const seen = new Set();
    for (const id of R.scope.branchIds) {
      const target = known.has(id)
        ? id
        : (st.index ? subjectOfNode(st.index, st.subjects, id)?.rootId : null);
      if (target && known.has(target) && !seen.has(target)) {
        seen.add(target);
        remapped.push(target);
      }
    }
    R.scope.branchIds = remapped;
  }
  if (!R.scope.branchIds.length) {
    const current = st.subjects?.find((s) => s.slug === st.slug);
    const fallback = current || st.subjects?.find((s) => s.slug === "cybersecurity") || st.subjects?.[0];
    if (fallback) R.scope.branchIds = [fallback.rootId];
  }
  R.scope.examVersion = readExamVersion();
  if (!R.lensChoice) R.lensChoice = readActiveLensId(reviseApi.safeStorage()) || null;
}

export function persistScope() {
  if (!R.store) return;
  R.store.settings.scope = sanitizeScope(R.scope);
  saveStore(R.store);
}

export function currentCatalog() {
  const st = appState();
  return collectCards(st.index, st.subjects, R.scope);
}

export function sectionOptions() {
  const st = appState();
  const rows = [];
  for (const sub of st.subjects || []) {
    if (!R.scope.branchIds.includes(sub.rootId)) continue;
    const kids = st.index.children.get(sub.rootId) || [];
    for (const id of kids) {
      const node = st.index.byId.get(id);
      if (!node) continue;
      rows.push({ id, title: node.title, branchId: sub.rootId, branchTitle: sub.title });
    }
  }
  return rows;
}

export function cyberSelected() {
  const st = appState();
  return (st.subjects || []).some((s) => s.slug === "cybersecurity" && R.scope.branchIds.includes(s.rootId));
}

export function onClick(e) {
  const btn = e.target.closest("[data-act]");
  if (!btn || !R.hooks.els.revise.contains(btn)) return;
  const act = btn.dataset.act;
  if (act === "leave") {
    if (!reviseApi.confirmLeaveMock()) return;
    R.hooks.leaveRevise?.();
  } else if (act === "to-hub" || act === "to-readiness") {
    if (!reviseApi.confirmLeaveMock()) return;
    reviseApi.stopMockTimer();
    reviseApi.stopDrillTimer();
    reviseApi.stopExamTimer?.();
    R.exam = null;
    R.view = "hub";
    if (act === "to-readiness") R.hubTab = "readiness";
    R.revealed = false;
    R.queue = act === "to-readiness" ? [] : R.queue;
    R.session = act === "to-readiness" ? null : R.session;
    R.cursor = act === "to-readiness" ? 0 : R.cursor;
    reviseApi.render();
  } else if (act === "start") {
    startSession();
  } else if (act === "reveal") {
    reveal();
  } else if (act === "grade") {
    applyGrade(btn.dataset.grade);
  } else if (act === "open-topic") {
    R.hooks.openNode?.(btn.dataset.id, { push: true });
  } else if (act === "export") {
    R.hooks.exportStudyProgress?.({ plain: false });
  } else if (act === "export-plain") {
    R.hooks.exportStudyProgress?.({ plain: true });
  } else if (act === "import") {
    R.hooks.promptImportProgress?.();
  } else if (act === "drill") {
    reviseApi.startDrill(btn.dataset.domain, btn.dataset.exam);
  } else if (act === "clear-history") {
    reviseApi.clearMockHistory();
  } else if (act === "history-more") {
    R.historyExpanded = true;
    reviseApi.render();
  } else if (act === "history-less") {
    R.historyExpanded = false;
    reviseApi.render();
  } else if (act === "reset") {
    doReset();
  } else if (act === "mock-start") {
    reviseApi.startMock(btn.dataset.len);
  } else if (act === "mock-flag") {
    reviseApi.toggleMockFlag();
  } else if (act === "mock-reveal") {
    reviseApi.revealMock();
  } else if (act === "mock-grade") {
    reviseApi.gradeMock(btn.dataset.grade);
  } else if (act === "mock-prev") {
    reviseApi.stepMock(-1);
  } else if (act === "mock-next") {
    reviseApi.stepMock(1);
  } else if (act === "mock-end") {
    reviseApi.finishMock("user");
  } else if (act === "mock-review") {
    R.view = "mock-review";
    reviseApi.render();
    R.hooks.els.revise.scrollTop = 0;
  } else if (act === "mock-summary") {
    R.view = "mock-summary";
    reviseApi.render();
    R.hooks.els.revise.scrollTop = 0;
  } else if (act === "clear-section") {
    R.scope.sectionIds = R.scope.sectionIds.filter((id) => id !== btn.dataset.id);
    persistScope();
    reviseApi.render();
  } else if (act === "hub-tab") {
    if (!reviseApi.confirmLeaveMock()) return;
    reviseApi.stopMockTimer();
    reviseApi.stopDrillTimer();
    reviseApi.stopExamTimer?.();
    R.mock = null;
    const tab = btn.dataset.tab;
    R.hubTab = tab === "pbq" ? "pbq" : tab === "readiness" ? "readiness" : tab === "exam" ? "exam" : "study";
    R.view = "hub";
    R.revealed = false;
    reviseApi.render();
  } else if (act.startsWith("exam-")) {
    reviseApi.onExamClick?.(act, btn);
  } else if (act === "ready-lens") {
    const lens = (R.lensPack?.lenses || []).find((item) => item.id === btn.dataset.id);
    if (!lens) return;
    R.pbqTrack = null;
    R.lensChoice = lens.id;
    R.readyFocus = null;
    writeActiveLensId(reviseApi.safeStorage(), lens.id);
    const ver = lensExamVersion(lens);
    if (ver === "801" || ver === "701") {
      writeExamVersion(ver);
      persistScope();
    }
    R.hooks.onLensChange?.(lens.id);
    reviseApi.render();
  } else if (act === "pbq-exam") {
    const pick = btn.dataset.lens;
    if (pick === "physics" || pick === "ai" || pick === "chemistry" || pick === "electrical") {
      R.pbqTrack = pick;
      R.scope.domainIds = [];
      reviseApi.render();
      return;
    }
    R.pbqTrack = null;
    const nextLens = pick === "cs0-003" ? "cs0-003" : pick === "sy0-701" ? "sy0-701" : "sy0-801";
    R.lensChoice = nextLens;
    R.readyFocus = null;
    writeActiveLensId(reviseApi.safeStorage(), nextLens);
    if (nextLens === "sy0-801" || nextLens === "sy0-701") {
      writeExamVersion(nextLens === "sy0-701" ? "701" : "801");
      persistScope();
    } else {
      R.scope.domainIds = [];
    }
    R.hooks.onLensChange?.(nextLens);
    reviseApi.render();
  } else if (act === "ready-obj") {
    R.readyFocus = R.readyFocus === btn.dataset.id ? null : btn.dataset.id;
    reviseApi.render();
    if (R.readyFocus) R.hooks.els.revise.querySelector(".ready-detail")?.focus?.();
  } else if (act === "ready-drill") {
    reviseApi.startWeakSpotDrill();
  } else if (act === "ready-drill-weak") {
    reviseApi.startWeakSpotDrill(String(btn.dataset.ids || "").split(",").filter(Boolean));
  } else if (act === "ready-drill-obj") {
    reviseApi.startObjectiveDrill(btn.dataset.id);
  } else if (act === "ready-pbq") {
    void reviseApi.openPbqFromReadiness(btn.dataset.id);
  } else if (act === "pbq-open") {
    reviseApi.openPbq(btn.dataset.id);
  } else if (act === "pbq-up" || act === "pbq-down") {
    reviseApi.movePbqItem(btn.dataset.id, act === "pbq-up" ? -1 : 1);
  } else if (act === "pbq-check") {
    reviseApi.checkPbq();
  } else if (act === "pbq-retry") {
    reviseApi.retryPbq();
  } else if (act === "pbq-next") {
    reviseApi.nextPbq();
  } else if (act === "pbq-back") {
    R.view = "hub";
    R.hubTab = "pbq";
    reviseApi.render();
  }
}

export function onChange(e) {
  const t = e.target;
  if (!R.hooks.els.revise.contains(t)) return;
  if (t.dataset.act === "branch") {
    const id = t.value;
    const set = new Set(R.scope.branchIds);
    if (t.checked) set.add(id);
    else set.delete(id);
    R.scope.branchIds = [...set];
    // Drop sections that no longer belong
    const allowed = new Set(sectionOptions().map((s) => s.id));
    R.scope.sectionIds = R.scope.sectionIds.filter((id) => allowed.has(id));
    if (!cyberSelected()) R.scope.domainIds = [];
    persistScope();
    reviseApi.render();
  } else if (t.dataset.act === "section") {
    const set = new Set(R.scope.sectionIds);
    if (t.checked) set.add(t.value);
    else set.delete(t.value);
    R.scope.sectionIds = [...set];
    persistScope();
    reviseApi.render();
  } else if (t.dataset.act === "domain") {
    const set = new Set(R.scope.domainIds);
    if (t.checked) set.add(t.value);
    else set.delete(t.value);
    R.scope.domainIds = [...set];
    persistScope();
    reviseApi.render();
  } else if (t.dataset.act === "exam-ver") {
    const ver = t.value === "701" ? "701" : "801";
    writeExamVersion(ver);
    const nextLens = ver === "701" ? "sy0-701" : "sy0-801";
    R.lensChoice = nextLens;
    writeActiveLensId(reviseApi.safeStorage(), nextLens);
    R.readyFocus = null;
    persistScope();
    R.hooks.onLensChange?.(nextLens);
    R.hooks.onStudyDataChanged?.();
    reviseApi.render();
  } else if (t.dataset.act === "mode") {
    R.scope.mode = t.value === "practice" || t.value === "keypoints" ? t.value : "flashcards";
    persistScope();
    reviseApi.render();
  } else if (t.dataset.act === "pbq-pick") {
    if (!R.pbqRun || R.pbqRun.grade) return;
    R.pbqRun.picks[t.dataset.item] = t.value;
  } else if (t.dataset.act === "pbq-toggle") {
    if (!R.pbqRun || R.pbqRun.grade) return;
    const set = new Set(R.pbqRun.selected);
    if (t.checked) set.add(t.value);
    else set.delete(t.value);
    R.pbqRun.selected = [...set];
  } else if (t.dataset.act === "new-per-day") {
    setNewPerDay(R.store, t.value);
    saveStore(R.store);
    R.hooks.onStudyDataChanged?.();
    if (R.view === "hub") reviseApi.render();
  }
}

export function onInput(e) {
  const t = e.target;
  if (t?.dataset.act !== "new-per-day") return;
  setNewPerDay(R.store, t.value);
  saveStore(R.store);
}

export function startSession() {
  R.store = loadStore();
  const { cards, failures } = currentCatalog();
  R.queue = buildQueue(R.store, cards);
  R.cursor = 0;
  R.revealed = false;
  R.session = { done: [], startedAt: Date.now(), skipped: failures.length };
  if (!R.queue.length) {
    R.view = "hub";
    R.hooks.toast?.("Nothing is due in this scope right now.");
    reviseApi.render();
    return;
  }
  R.view = "study";
  markCurrentIntroduced();
  reviseApi.render();
  R.hooks.els.revise.scrollTop = 0;
}

export function markCurrentIntroduced() {
  const card = R.queue[R.cursor];
  if (!card) return;
  markIntroduced(R.store, card.id);
  saveStore(R.store);
  R.hooks.onStudyDataChanged?.();
}

export function reveal() {
  if (R.view !== "study" || R.revealed) return;
  R.revealed = true;
  reviseApi.render();
}

export function applyGrade(grade) {
  if (R.view !== "study" || !R.revealed) return;
  if (!["again", "hard", "good", "easy"].includes(grade)) return;
  const card = R.queue[R.cursor];
  if (!card) return;
  review(R.store, card.id, grade);
  saveStore(R.store);
  R.hooks.onStudyDataChanged?.();
  R.session.done.push({ id: card.id, grade });
  if (grade === "again" && R.session?.kind !== "weak-spot") {
    const later = R.queue.slice(R.cursor + 1).some((c) => c.id === card.id);
    if (!later) R.queue.push(card);
  }
  const drillExpired = R.session?.kind === "weak-spot" && (R.session.timeUp || (R.session.endsAt && Date.now() >= R.session.endsAt));
  if (drillExpired) R.session.timeUp = true;
  R.cursor += 1;
  R.revealed = false;
  if (R.cursor >= R.queue.length || drillExpired) {
    R.view = "summary";
    reviseApi.render();
    R.hooks.els.revise.scrollTop = 0;
    R.hooks.onDueChange?.();
    return;
  }
  markCurrentIntroduced();
  reviseApi.render();
  R.hooks.els.revise.scrollTop = 0;
}

export function onKey(e) {
  if (!reviseApi.isReviseVisible()) return;
  const tag = (e.target?.tagName || "").toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select" || e.target?.isContentEditable) return;
  if (R.view === "mock") {
    reviseApi.onMockKey(e);
    return;
  }
  if (R.view === "exam") {
    reviseApi.onExamKey?.(e);
    return;
  }
  if (R.view !== "study") return;
  if (e.key === " " || e.code === "Space") {
    e.preventDefault();
    if (!R.revealed) reveal();
    return;
  }
  if (!R.revealed) return;
  if (e.key === "1") { e.preventDefault(); applyGrade("again"); }
  else if (e.key === "2") { e.preventDefault(); applyGrade("hard"); }
  else if (e.key === "3") { e.preventDefault(); applyGrade("good"); }
  else if (e.key === "4") { e.preventDefault(); applyGrade("easy"); }
}

export function doReset() {
  const ok = window.confirm("Reset all revision progress on this device? This cannot be undone unless you have an export.");
  if (!ok) return;
  resetProgress(R.store);
  saveStore(R.store);
  R.view = "hub";
  R.session = null;
  R.queue = [];
  reviseApi.render();
  R.hooks.onDueChange?.();
  R.hooks.onStudyDataChanged?.();
  R.hooks.toast?.("Revision progress has been cleared.");
}

export function readExamVersion() {
  try {
    const v = localStorage.getItem(EXAM_VER_KEY);
    if (v === "701" || v === "801") return v;
  } catch { /* ignore */ }
  return "801";
}

export function writeExamVersion(ver) {
  R.scope.examVersion = ver === "701" ? "701" : "801";
  try { localStorage.setItem(EXAM_VER_KEY, R.scope.examVersion); } catch { /* ignore */ }
}

export function cyberSubject() {
  return (appState().subjects || []).find((s) => s.slug === "cybersecurity") || null;
}

export function everyCard(st = appState()) {
  if (!st?.index) return [];
  const out = [];
  for (const mode of CARD_MODES) {
    const { cards } = collectCards(st.index, st.subjects, {
      branchIds: [],
      sectionIds: [],
      domainIds: [],
      mode,
    });
    out.push(...cards);
  }
  return out;
}

export function startDueSession() {
  R.store = loadStore();
  const saved = R.store;
  const due = everyCard().filter((card) => isDue(saved.cards?.[card.id]));
  due.sort((a, b) => {
    const da = saved.cards[a.id]?.due || 0;
    const db = saved.cards[b.id]?.due || 0;
    return da - db || a.id.localeCompare(b.id);
  });
  R.queue = due;
  R.cursor = 0;
  R.revealed = false;
  R.session = { done: [], startedAt: Date.now(), skipped: 0, dueOnly: true };
  if (!R.queue.length) {
    R.view = "hub";
    R.hooks.toast?.("Nothing is due right now.");
    reviseApi.render();
    return;
  }
  R.view = "study";
  markCurrentIntroduced();
  reviseApi.render();
  if (R.hooks.els.revise) R.hooks.els.revise.scrollTop = 0;
}
