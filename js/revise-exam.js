/**
 * Scenario MCQ Bank & Mock Exam Simulator UI inside Revise.
 * Supports Coach Mode (untimed, instant 4-option rationales, trap badges, log to topic note)
 * and Timed Exam Mode (live countdown, navigator, flag, Score Report & review).
 */
import { escapeHtml, inline } from "./notes.js";
import {
  EXAM_PRESETS, EXAM_TRACKS, PASS_SCALED, buildExamSession, clearExamStore, examTrackMeta,
  filterQuestions, gradeExamSession, loadExamStore, loadMcqPack, missedQuestionIds,
  recordExamAttempt, recordQuestionOutcome, saveExamStore,
} from "./mcq.js";
import { R, reviseApi } from "./revise-state.js";

const LETTERS = ["A", "B", "C", "D"];

function examShell(body, kicker) {
  return `<div class="rev-page exam-page">
    <div class="rev-top">
      <button type="button" class="rev-back" data-act="leave" aria-label="Back to the map">Back</button>
      <div class="rev-top-title">
        <h1>Revise</h1>
        <p class="rev-kicker">${escapeHtml(kicker)}</p>
      </div>
    </div>
    <div class="rev-body">
      ${reviseApi.revTabs()}
      <div id="rev-tab-panel" role="tabpanel" aria-labelledby="rev-tab-exam">${body}</div>
    </div>
  </div>`;
}

function getPack() {
  if (!R.mcqPack) {
    const st = reviseApi.appState?.();
    if (st?.mcqPack) R.mcqPack = st.mcqPack;
  }
  return R.mcqPack;
}

export async function finishMcqLoad() {
  const epoch = R.mcqEpoch;
  let pack;
  try { pack = await loadMcqPack(reviseApi.appState()?.key); }
  catch { pack = { version: 1, questions: [], missing: true }; }
  if (epoch !== R.mcqEpoch) return;
  R.mcqPack = pack;
  R.mcqLoading = false;
  if (reviseApi.isReviseVisible() && R.view === "hub" && R.hubTab === "exam") reviseApi.render();
}

export function stopExamTimer() {
  if (R.examTimer) { clearInterval(R.examTimer); R.examTimer = 0; }
}

export function ensureExamTimer() {
  if (R.examTimer || R.view !== "exam" || R.exam?.mode !== "timed" || R.exam.finishedAt) return;
  R.examTimer = setInterval(tickExamClock, 250);
}

export function tickExamClock() {
  if (R.view !== "exam" || R.exam?.mode !== "timed" || R.exam.finishedAt) { stopExamTimer(); return; }
  const left = (R.exam.endsAt || 0) - Date.now();
  const el = R.hooks?.els?.revise?.querySelector("[data-exam-clock]");
  if (el) {
    const next = reviseApi.formatClock(left);
    if (el.textContent !== next) el.textContent = next;
    el.classList.toggle("is-warn", left > 60 * 1000 && left <= 5 * 60 * 1000);
    el.classList.toggle("is-low", left <= 60 * 1000);
  }
  if (left <= 0) finishExam("time");
}

function activeTrackId() {
  return R.examTrack || "sy0-801";
}

function bankQuestions(pack, exam = activeTrackId()) {
  return filterQuestions(pack?.questions || [], { exam });
}

function examTrackControl(pack, currentId) {
  const tracks = EXAM_TRACKS.filter((t) => t.id === "sy0-801" || !pack || bankQuestions(pack, t.id).length > 0);
  const buttons = tracks.map((t) => {
    const on = currentId === t.id;
    return `<button type="button" class="ready-lens ${on ? "on" : ""}" data-act="exam-track" data-exam="${escapeHtml(t.id)}" aria-pressed="${on ? "true" : "false"}">${escapeHtml(t.label)}</button>`;
  }).join("");
  return `<div class="rev-fieldset"><div class="ready-lenses" role="group" aria-label="Exam subject filter">${buttons}</div></div>`;
}

export function renderExamHub() {
  const pack = getPack();
  if (!pack && !R.mcqLoading) { R.mcqLoading = true; void finishMcqLoad(); }
  const trackId = activeTrackId();
  const meta = examTrackMeta(trackId);
  const trackSwitch = examTrackControl(pack, trackId);
  const kicker = `${meta.label} scenario MCQs with option elimination, trap-type diagnostics, and note logging.`;
  if (!pack) {
    return examShell(`<section class="rev-card-block" aria-busy="true">
      <div class="exam-hub-head"><h2>Mock Exam</h2><span class="exam-badge-chip">${escapeHtml(meta.label)}</span></div>
      ${trackSwitch}
      <p class="pbq-empty" role="status">Loading scenario question bank…</p>
    </section>`, kicker);
  }
  const pool = bankQuestions(pack, trackId);
  if (!pool.length) {
    return examShell(`<section class="rev-card-block">
      <div class="exam-hub-head"><h2>Mock Exam</h2><span class="exam-badge-chip">${escapeHtml(meta.label)}</span></div>
      ${trackSwitch}
      <p class="pbq-empty" role="status">No scenario MCQs are available yet.</p>
    </section>`, kicker);
  }

  const store = loadExamStore(reviseApi.safeStorage());
  const missedIds = missedQuestionIds(store.stats);
  const missedCount = pool.filter((q) => missedIds.includes(q.id)).length;
  const attemptedCount = pool.filter((q) => (store.stats[q.id]?.attempts || 0) > 0).length;
  const masteredCount = pool.filter((q) => store.stats[q.id]?.lastCorrect === true).length;
  const trackHistory = store.history.filter((att) => (att.exam || "sy0-801") === trackId);
  const latest = trackHistory[0] || store.history[0] || null;

  const activeDom = R.examDomain || "all";
  const coachPills = [
    { id: "all", label: `All (${pool.length})` },
    ...meta.domains.map((d) => {
      const n = pool.filter((q) => q.domain === d.id).length;
      return { id: d.id, label: `D${d.id[0]} · ${d.weight}% (${n})` };
    }),
  ].map((p) => {
    const on = activeDom === p.id;
    return `<button type="button" class="exam-pill ${on ? "on" : ""}" data-act="exam-domain" data-domain="${escapeHtml(p.id)}" aria-pressed="${on ? "true" : "false"}">${escapeHtml(p.label)}</button>`;
  }).join("");
  const missedBtnOn = activeDom === "missed";
  const missedDisabled = missedCount === 0;
  const missedPill = `<button type="button" class="exam-pill exam-pill-missed ${missedBtnOn ? "on" : ""}" data-act="exam-domain" data-domain="missed" aria-pressed="${missedBtnOn ? "true" : "false"}" ${missedDisabled ? "disabled" : ""}>Missed Only (${missedCount})</button>`;

  const selectedCount = activeDom === "missed" ? missedCount : activeDom === "all" ? pool.length : pool.filter((q) => q.domain === activeDom).length;

  const presetsHtml = EXAM_PRESETS.map((p) => {
    const draw = Math.min(p.count, pool.length);
    const mins = Math.min(p.minutes, draw);
    return `<button type="button" class="exam-preset" data-act="exam-start-timed" data-preset="${escapeHtml(p.id)}">
      <strong>${escapeHtml(p.label)}</strong>
      <span>${draw} Qs · ${mins} min · weighted</span>
    </button>`;
  }).join("");

  const historyHtml = store.history.length ? `<div class="exam-history">
    <div class="exam-history-head">
      <h3 class="rev-sub">Recent timed attempts</h3>
      <button type="button" class="tool danger exam-clear-btn" data-act="exam-clear">Clear history</button>
    </div>
    <ul class="exam-history-list">${store.history.slice(0, 8).map((att) => `
      <li class="exam-hist-row">
        <span class="exam-hist-when">${escapeHtml(reviseApi.formatWhen(att.date))}</span>
        <span class="exam-hist-label">${escapeHtml(att.label)}</span>
        <span class="exam-hist-score">${att.scaled}/900 (${att.rawPct}%)</span>
        <span class="exam-verdict-pill ${att.passed ? "is-pass" : "is-fail"}">${att.passed ? "Pass" : "Below 750"}</span>
        ${att.topTrap ? `<span class="exam-trap-mini">${escapeHtml(att.topTrap)}</span>` : ""}
      </li>`).join("")}
    </ul>
  </div>` : "";

  return examShell(`<section class="rev-card-block exam-hub-card">
    <div class="exam-hub-head">
      <div>
        <h2>Scenario MCQ Bank</h2>
        <p class="rev-fine">${pool.length} exam-grade ${escapeHtml(meta.title)} scenarios mapped to verified topics and balanced domain weights. Progress saves locally in <code>kc.exam.v1</code>.</p>
      </div>
      <span class="exam-badge-chip">${escapeHtml(meta.label)}</span>
    </div>
    ${trackSwitch}
    <dl class="rev-stats exam-hub-stats">
      <div><dt>Bank</dt><dd>${pool.length}</dd></div>
      <div><dt>Practiced</dt><dd>${attemptedCount}</dd></div>
      <div><dt>Last Correct</dt><dd>${masteredCount}</dd></div>
      <div><dt>Active Misses</dt><dd>${missedCount}</dd></div>
      <div><dt>Latest Scaled</dt><dd>${latest ? `${latest.scaled}/900` : "—"}</dd></div>
    </dl>
  </section>
  <div class="exam-mode-grid">
    <section class="rev-card-block exam-mode-card">
      <div class="exam-mode-title">
        <h3>Coach Mode</h3>
        <span class="exam-mode-tag">Untimed · Default</span>
      </div>
      <p class="rev-fine">Eliminate distractors with strike-through, lock in your pick, and inspect all 4 rationales, the trap type, and one-click note logging.</p>
      <div class="exam-pills" role="group" aria-label="Coach Mode filter">${coachPills}${missedPill}</div>
      ${missedDisabled ? `<p class="rev-fine exam-muted-hint">Missed Only unlocks automatically after you miss a question.</p>` : ""}
      <div class="exam-start-bar">
        <button type="button" class="solid" data-act="exam-start-coach" ${selectedCount ? "" : "disabled"}>Start Coach Mode (${selectedCount}Q)</button>
      </div>
    </section>
    <section class="rev-card-block exam-mode-card">
      <div class="exam-mode-title">
        <h3>Timed Exam Mode</h3>
        <span class="exam-mode-tag is-amber">Pass: ${PASS_SCALED}/900</span>
      </div>
      <p class="rev-fine">Simulated exam pacing (1 min/question) with countdown timer, question navigator, review flags, and a full trap-type score report on submit.</p>
      <div class="exam-presets">${presetsHtml}</div>
    </section>
  </div>
  ${historyHtml}`, kicker);
}

function rationaleListHtml(item, showResult) {
  if (!showResult) return "";
  const q = item.question;
  const rows = item.order.map((origIdx, dispPos) => {
    const isCorrect = dispPos === item.correctPos;
    const isPicked = dispPos === item.pickedPos;
    const cls = isCorrect ? "is-correct" : isPicked ? "is-wrong" : "is-neutral";
    const mark = isCorrect ? "✓ Correct" : isPicked ? "✕ Your pick" : "Distractor";
    return `<li class="exam-rat-item ${cls}">
      <div class="exam-rat-head">
        <span class="exam-rat-letter">${LETTERS[dispPos]}</span>
        <span class="exam-rat-mark">${mark}</span>
      </div>
      <p class="exam-rat-opt">${inline(q.options[origIdx])}</p>
      <p class="exam-rat-why">${inline(q.rationales[origIdx])}</p>
    </li>`;
  }).join("");
  return `<div class="exam-rationales">
    <div class="exam-rat-bar">
      <h2>Option Breakdown</h2>
      <span class="exam-trap-badge">${escapeHtml(q.trapType)}</span>
    </div>
    <ul class="exam-rat-list">${rows}</ul>
  </div>`;
}

function topicActionsHtml(item, indexPos) {
  const q = item.question;
  const idx = reviseApi.appState()?.index;
  const links = (q.nodeIds || []).map((id) => {
    const title = idx?.byId?.get(id)?.title || id;
    return `<button type="button" class="exam-topic-chip" data-act="open-topic" data-id="${escapeHtml(id)}">Open: ${escapeHtml(title)}</button>`;
  }).join("");
  const primaryId = q.nodeIds?.[0] || "";
  const logBtn = primaryId
    ? `<button type="button" class="tool exam-log-btn ${item.noteLogged ? "is-logged" : ""}" data-act="exam-log-note" data-idx="${indexPos}" ${item.noteLogged ? "disabled" : ""}>${item.noteLogged ? "✓ Logged to topic note" : "Log mistake to topic note"}</button>`
    : "";
  return `<div class="exam-topic-actions">${links}${logBtn}</div>`;
}

function optionListHtml(item, isLocked) {
  const struckSet = new Set(item.struck || []);
  const rows = item.order.map((origIdx, dispPos) => {
    const letter = LETTERS[dispPos];
    const picked = item.pickedPos === dispPos;
    const struck = struckSet.has(dispPos);
    let cls = "";
    if (isLocked) {
      if (dispPos === item.correctPos) cls = "is-correct";
      else if (picked) cls = "is-wrong";
      else cls = "is-dim";
    } else if (picked) {
      cls = "is-selected";
    }
    if (struck) cls += " is-struck";
    const statusGlyph = isLocked
      ? (dispPos === item.correctPos ? `<span class="exam-opt-state" aria-hidden="true">✓</span>` : picked ? `<span class="exam-opt-state" aria-hidden="true">✕</span>` : "")
      : "";
    return `<div class="exam-opt-row ${cls}">
      <button type="button" class="exam-opt-btn" data-act="exam-pick" data-pos="${dispPos}" aria-pressed="${picked ? "true" : "false"}" ${isLocked ? "disabled" : ""}>
        <span class="exam-opt-letter">${letter}</span>
        <span class="exam-opt-text">${inline(item.question.options[origIdx])}</span>
        ${statusGlyph}
      </button>
      <button type="button" class="exam-strike-btn" data-act="exam-strike" data-pos="${dispPos}" aria-pressed="${struck ? "true" : "false"}" aria-label="${struck ? `Restore option ${letter}` : `Strike through option ${letter}`}" ${isLocked ? "disabled" : ""}>${struck ? "Undo" : "Strike"}</button>
    </div>`;
  }).join("");
  return `<div class="exam-options" role="group" aria-label="Answer choices">${rows}</div>`;
}

function navigatorHtml(exam) {
  const pills = exam.items.map((it, idx) => {
    const cur = idx === exam.cursor;
    const ans = it.pickedPos != null;
    const cls = [
      "exam-nav-btn",
      cur ? "is-current" : "",
      ans ? "is-answered" : "",
      it.flagged ? "is-flagged" : "",
    ].filter(Boolean).join(" ");
    const state = [
      cur ? "current" : "",
      ans ? "answered" : "unanswered",
      it.flagged ? "flagged" : "",
    ].filter(Boolean).join(", ");
    return `<button type="button" class="${cls}" data-act="exam-jump" data-idx="${idx}" aria-label="Question ${idx + 1}, ${state}" aria-current="${cur ? "step" : "false"}">${idx + 1}${it.flagged ? `<span class="exam-nav-flag" aria-hidden="true">★</span>` : ""}</button>`;
  }).join("");
  return `<nav class="exam-nav-grid" aria-label="Question navigator">${pills}</nav>`;
}

export function renderExamSession() {
  const exam = R.exam;
  if (!exam || !exam.items.length) return renderExamHub();
  const item = exam.items[exam.cursor];
  const q = item.question;
  const total = exam.items.length;
  const n = exam.cursor + 1;
  const isCoach = exam.mode === "coach";
  const isLocked = isCoach && item.locked;
  const isCorrect = isLocked && item.pickedPos === item.correctPos;
  const flaggedCount = exam.items.filter((it) => it.flagged).length;
  const answeredCount = exam.items.filter((it) => it.pickedPos != null).length;

  const leftMs = exam.mode === "timed" ? (exam.endsAt - Date.now()) : 0;
  const clockCls = leftMs <= 60 * 1000 ? "is-low" : leftMs <= 5 * 60 * 1000 ? "is-warn" : "";
  const clock = exam.mode === "timed"
    ? `<div class="exam-clock ${clockCls}" data-exam-clock role="timer" aria-live="off">${reviseApi.formatClock(leftMs)}</div>`
    : `<span class="exam-badge-chip">Coach · Untimed</span>`;

  const verdict = isLocked
    ? `<div class="exam-verdict ${isCorrect ? "is-pass" : "is-fail"}" role="status">
        <strong>${isCorrect ? "✓ Correct" : "✕ Incorrect"}</strong>
        <span class="exam-trap-badge">${escapeHtml(q.trapType)}</span>
      </div>`
    : "";

  const coachActions = isCoach
    ? (isLocked
      ? `${topicActionsHtml(item, exam.cursor)}`
      : `<div class="exam-lock-row"><button type="button" class="solid" data-act="exam-check" ${item.pickedPos == null ? "disabled" : ""}>Check answer</button></div>`)
    : "";

  const confirmBanner = exam.confirmSubmit
    ? `<div class="exam-confirm-bar" role="alert">
        <span>Submit now? <strong>${total - answeredCount}</strong> unanswered question${total - answeredCount === 1 ? "" : "s"} count as missed.</span>
        <div class="exam-confirm-btns">
          <button type="button" class="solid" data-act="exam-submit-confirm">Confirm submit</button>
          <button type="button" class="tool" data-act="exam-submit-cancel">Keep working</button>
        </div>
      </div>`
    : "";

  const meta = examTrackMeta(exam.exam);
  return `<div class="rev-page rev-study exam-page">
    <div class="rev-top">
      <button type="button" class="rev-back" data-act="exam-exit">Exit</button>
      <div class="rev-top-title">
        <h1>${escapeHtml(exam.label)}</h1>
        <p class="rev-kicker">${escapeHtml(meta.label)} · Question ${n} of ${total} · Domain ${escapeHtml(q.domain)} · Obj ${escapeHtml(q.objective)}${flaggedCount ? ` · ${flaggedCount} flagged` : ""}</p>
      </div>
      ${clock}
    </div>
    <div class="rev-progress-bar" aria-hidden="true"><span style="width:${Math.round((n / total) * 100)}%"></span></div>
    ${confirmBanner}
    <div class="rev-body rev-study-body">
      <article class="rev-flash exam-card">
        <div class="exam-card-meta">
          <span class="exam-chip-id">${escapeHtml(q.id.toUpperCase())}</span>
          <span class="exam-chip-dom">Domain ${escapeHtml(q.domain)} · ${escapeHtml(q.objective)}</span>
          ${exam.mode === "timed"
            ? `<button type="button" class="exam-flag-btn ${item.flagged ? "on" : ""}" data-act="exam-flag" aria-pressed="${item.flagged ? "true" : "false"}">${item.flagged ? "★ Flagged" : "☆ Flag for review"}</button>`
            : ""}
        </div>
        <div class="exam-stem">${reviseApi.faceHtml(q.stem)}</div>
        ${optionListHtml(item, isLocked)}
        ${verdict}
        ${coachActions}
        ${rationaleListHtml(item, isLocked)}
      </article>
      <div class="exam-controls">
        <button type="button" class="tool" data-act="exam-prev" ${exam.cursor === 0 ? "disabled" : ""}>← Previous</button>
        ${exam.mode === "timed"
          ? `<button type="button" class="solid" data-act="exam-submit">Submit exam</button>`
          : (exam.cursor < total - 1
            ? `<button type="button" class="solid" data-act="exam-next">Next →</button>`
            : `<button type="button" class="solid" data-act="exam-submit">Finish &amp; Report</button>`)}
        ${exam.mode === "timed" && exam.cursor < total - 1
          ? `<button type="button" class="tool" data-act="exam-next">Next →</button>`
          : ""}
      </div>
      ${exam.mode === "timed" ? `<section class="rev-card-block exam-nav-card"><div class="exam-nav-head"><span>Navigator (${answeredCount}/${total} answered)</span><span class="rev-fine">Keys: 1–4 pick · F flag · ←/→ move</span></div>${navigatorHtml(exam)}</section>` : `<p class="rev-keys">Keys: 1–4 pick · Enter checks answer · ←/→ move.</p>`}
    </div>
  </div>`;
}

export function finishExam(reason = "user") {
  const exam = R.exam;
  if (!exam || R.view === "exam-report") return;
  stopExamTimer();
  exam.confirmSubmit = false;
  exam.endedBecause = reason === "time" ? "time" : "user";
  if (!exam.finishedAt) exam.finishedAt = Date.now();
  if (!exam.saved) {
    let store = loadExamStore(reviseApi.safeStorage());
    if (exam.mode === "timed") {
      for (const it of exam.items) {
        if (it.pickedPos == null) continue;
        store = recordQuestionOutcome(store, it.question.id, it.pickedPos === it.correctPos, exam.finishedAt);
      }
      const report = gradeExamSession(exam);
      store = recordExamAttempt(store, exam, report, exam.finishedAt);
    }
    saveExamStore(reviseApi.safeStorage(), store);
    R.hooks?.onStudyDataChanged?.();
    exam.saved = true;
  }
  R.examReviewFilter = "missed-flagged";
  R.view = "exam-report";
  reviseApi.render();
  if (R.hooks?.els?.revise) R.hooks.els.revise.scrollTop = 0;
}

export function renderExamReport() {
  const exam = R.exam;
  if (!exam) return renderExamHub();
  const meta = examTrackMeta(exam.exam);
  const report = gradeExamSession(exam);
  const filter = R.examReviewFilter === "all" ? "all" : "missed-flagged";
  const shown = filter === "all" ? report.reviewItems : report.reviewItems.filter((r) => !r.isCorrect || r.isFlagged);

  const domainBars = report.byDomain.map((d) => {
    const tier = d.pct >= 83 ? "is-pass" : d.pct >= 65 ? "is-warn" : "is-fail";
    return `<div class="exam-bar-row">
      <div class="exam-bar-head">
        <span><strong>${escapeHtml(d.id)} ${escapeHtml(d.title)}</strong> <small>(${d.weight}% weight)</small></span>
        <span class="exam-bar-val">${d.correct}/${d.total} (${d.pct}%)</span>
      </div>
      <div class="exam-meter ${tier}" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${d.pct}" aria-label="Domain ${escapeHtml(d.id)} accuracy">
        <span style="width:${d.pct}%"></span>
      </div>
    </div>`;
  }).join("");

  const trapRows = report.byTrap.map((t) => {
    const top = report.topTrap && report.topTrap.trapType === t.trapType && t.missed > 0;
    return `<li class="exam-trap-row ${top ? "is-top" : ""}">
      <span class="exam-trap-name">${escapeHtml(t.trapType)}${top ? ` <small class="exam-top-tag">Top miss</small>` : ""}</span>
      <span class="exam-trap-stat">${t.missed}/${t.total} missed (${t.missPct}%)</span>
    </li>`;
  }).join("");

  const reviewCards = shown.map((r) => {
    const q = r.item.question;
    const status = r.isCorrect ? "✓ Correct" : r.isAnswered ? "✕ Incorrect" : "— Unanswered";
    const sCls = r.isCorrect ? "is-pass" : "is-fail";
    return `<article class="rev-flash exam-review-card">
      <div class="exam-card-meta">
        <span class="exam-verdict-pill ${sCls}">${status}</span>
        ${r.isFlagged ? `<span class="exam-badge-chip is-amber">★ Flagged</span>` : ""}
        <span class="exam-chip-dom">Q${r.index + 1} · Domain ${escapeHtml(q.domain)} · Obj ${escapeHtml(q.objective)}</span>
        <span class="exam-trap-badge">${escapeHtml(q.trapType)}</span>
      </div>
      <div class="exam-stem">${reviseApi.faceHtml(q.stem)}</div>
      ${rationaleListHtml(r.item, true)}
      ${topicActionsHtml(r.item, r.index)}
    </article>`;
  }).join("");

  const timeNote = exam.endedBecause === "time" ? " Time expired and the exam auto-submitted." : "";
  return `<div class="rev-page exam-page">
    <div class="rev-top">
      <button type="button" class="rev-back" data-act="exam-hub">Back</button>
      <div class="rev-top-title">
        <h1>Score Report</h1>
        <p class="rev-kicker">${escapeHtml(meta.label)} · ${escapeHtml(exam.label)} · ${reviseApi.formatDuration(Math.round(((exam.finishedAt || Date.now()) - exam.startedAt) / 1000))}${escapeHtml(timeNote)}</p>
      </div>
    </div>
    <div class="rev-body">
      <section class="rev-card-block exam-report-hero ${report.passed ? "is-pass" : "is-fail"}">
        <div class="exam-scaled">
          <span class="exam-scaled-num">${report.scaled}</span>
          <span class="exam-scaled-den">/ 900</span>
        </div>
        <div class="exam-hero-copy">
          <p class="exam-verdict-line">${report.passed ? "✓ Estimated Pass" : "✕ Below Passing Line"} — benchmark ${PASS_SCALED}/900</p>
          <p class="rev-fine">Raw accuracy: <strong>${report.correct}/${report.total} (${report.rawPct}%)</strong> · ${report.incorrect} wrong · ${report.unanswered} unanswered · ${report.flagged} flagged. Scaled estimate is for study tracking only.</p>
        </div>
        <div class="exam-hero-actions">
          <button type="button" class="solid" data-act="exam-hub">Mock Exam Hub</button>
        </div>
      </section>
      <div class="exam-mode-grid">
        <section class="rev-card-block">
          <h2 class="rev-sub-h">Domain Accuracy</h2>
          <div class="exam-bars">${domainBars}</div>
        </section>
        <section class="rev-card-block">
          <h2 class="rev-sub-h">Trap-Type Breakdown</h2>
          <p class="rev-fine">${report.topTrap ? `Biggest leak: <strong>${escapeHtml(report.topTrap.trapType)}</strong> (${report.topTrap.missed}/${report.topTrap.total} missed).` : "Clean sweep — zero traps missed in this session."}</p>
          <ul class="exam-trap-list">${trapRows}</ul>
        </section>
      </div>
      <section class="rev-card-block">
        <div class="exam-review-head">
          <h2 class="rev-sub-h">Review Missed &amp; Flagged</h2>
          <div class="exam-pills" role="group" aria-label="Review filter">
            <button type="button" class="exam-pill ${filter === "missed-flagged" ? "on" : ""}" data-act="exam-review-filter" data-filter="missed-flagged" aria-pressed="${filter === "missed-flagged" ? "true" : "false"}">Missed &amp; Flagged (${report.reviewItems.filter((r) => !r.isCorrect || r.isFlagged).length})</button>
            <button type="button" class="exam-pill ${filter === "all" ? "on" : ""}" data-act="exam-review-filter" data-filter="all" aria-pressed="${filter === "all" ? "true" : "false"}">All (${report.total})</button>
          </div>
        </div>
        <div class="exam-review-list">${reviewCards || `<p class="pbq-empty">No missed or flagged items in this session.</p>`}</div>
      </section>
    </div>
  </div>`;
}

function logMistakeToNote(idx) {
  const item = R.exam?.items?.[idx];
  if (!item || item.noteLogged) return;
  const q = item.question;
  const primaryId = q.nodeIds?.[0];
  if (!primaryId) return;
  const day = new Date().toISOString().slice(0, 10);
  const tag = examTrackMeta(R.exam?.exam).label;
  const why = String(q.rationales[q.answer] || "").replace(/^Correct\.\s*/i, "");
  const line = `[${tag} ${q.objective} · ${q.trapType} · ${day}] ${q.id.toUpperCase()} takeaway: ${q.options[q.answer]} — ${why}`;
  if (R.hooks?.appendTopicNote?.(primaryId, line)) {
    item.noteLogged = true;
    const title = reviseApi.appState()?.index?.byId?.get(primaryId)?.title || primaryId;
    R.hooks?.toast?.(`Logged takeaway to "${title}"`);
    reviseApi.render();
  } else {
    R.hooks?.toast?.("Could not save note on this device.");
  }
}

export function onExamClick(act, btn) {
  if (act === "exam-track") {
    R.examTrack = btn.dataset.exam || "sy0-801";
    R.examDomain = "all";
    reviseApi.render();
    return;
  }
  if (act === "exam-domain") { R.examDomain = btn.dataset.domain || "all"; reviseApi.render(); return; }
  if (act === "exam-hub") { stopExamTimer(); R.exam = null; R.view = "hub"; R.hubTab = "exam"; reviseApi.render(); return; }
  if (act === "exam-exit") {
    if (R.exam?.mode === "timed" && !R.exam.finishedAt) {
      if (!reviseApi.confirmLeaveMock()) return;
    } else {
      stopExamTimer(); R.exam = null; R.view = "hub";
    }
    R.hubTab = "exam";
    reviseApi.render();
    return;
  }
  if (act === "exam-clear") {
    if (!window.confirm("Clear all MCQ progress and timed exam history?")) return;
    clearExamStore(reviseApi.safeStorage());
    R.hooks?.onStudyDataChanged?.();
    R.examDomain = "all";
    reviseApi.render();
    R.hooks?.toast?.("Mock exam history cleared.");
    return;
  }
  if (act === "exam-start-coach") {
    const trackId = activeTrackId();
    const meta = examTrackMeta(trackId);
    const pool = bankQuestions(getPack(), trackId);
    const store = loadExamStore(reviseApi.safeStorage());
    const dom = R.examDomain || "all";
    const label = dom === "missed" ? `Coach · ${meta.label} Missed` : dom === "all" ? `Coach Mode · All ${meta.label}` : `Coach Mode · ${meta.label} D${dom[0]}`;
    R.exam = buildExamSession(pool, { mode: "coach", exam: trackId, domain: dom === "missed" ? "all" : dom, missedOnly: dom === "missed", stats: store.stats, label });
    if (!R.exam.items.length) { R.exam = null; R.hooks?.toast?.("No questions match this filter."); return; }
    R.view = "exam";
    reviseApi.render();
    if (R.hooks?.els?.revise) R.hooks.els.revise.scrollTop = 0;
    return;
  }
  if (act === "exam-start-timed") {
    const trackId = activeTrackId();
    const meta = examTrackMeta(trackId);
    const preset = EXAM_PRESETS.find((p) => p.id === btn.dataset.preset) || EXAM_PRESETS[0];
    const pool = bankQuestions(getPack(), trackId);
    const draw = Math.min(preset.count, pool.length);
    R.exam = buildExamSession(pool, { mode: "timed", exam: trackId, domain: "all", count: draw, minutes: Math.min(preset.minutes, draw), presetId: preset.id, label: `${meta.label} · ${preset.label}` });
    if (!R.exam.items.length) { R.exam = null; R.hooks?.toast?.("No scenario MCQs available."); return; }
    R.view = "exam";
    reviseApi.render();
    if (R.hooks?.els?.revise) R.hooks.els.revise.scrollTop = 0;
    return;
  }
  if (act === "exam-review-filter") {
    R.examReviewFilter = btn.dataset.filter === "all" ? "all" : "missed-flagged";
    reviseApi.render();
    return;
  }
  if (act === "exam-log-note") {
    logMistakeToNote(Number(btn.dataset.idx));
    return;
  }
  const exam = R.exam;
  if (!exam || !exam.items.length) return;
  const item = exam.items[exam.cursor];
  if (act === "exam-pick") {
    if (exam.mode === "coach" && item.locked) return;
    const pos = Number(btn.dataset.pos);
    if (!Number.isInteger(pos) || pos < 0 || pos > 3) return;
    item.pickedPos = pos;
    item.struck = (item.struck || []).filter((s) => s !== pos);
    reviseApi.render();
  } else if (act === "exam-strike") {
    if (exam.mode === "coach" && item.locked) return;
    const pos = Number(btn.dataset.pos);
    const set = new Set(item.struck || []);
    if (set.has(pos)) set.delete(pos);
    else set.add(pos);
    item.struck = [...set];
    reviseApi.render();
  } else if (act === "exam-check") {
    if (exam.mode !== "coach" || item.locked || item.pickedPos == null) return;
    item.locked = true;
    const ok = item.pickedPos === item.correctPos;
    const store = recordQuestionOutcome(loadExamStore(reviseApi.safeStorage()), item.question.id, ok);
    saveExamStore(reviseApi.safeStorage(), store);
    R.hooks?.onStudyDataChanged?.();
    reviseApi.render();
  } else if (act === "exam-flag") {
    item.flagged = !item.flagged;
    reviseApi.render();
  } else if (act === "exam-prev" && exam.cursor > 0) {
    exam.cursor -= 1;
    reviseApi.render();
  } else if (act === "exam-next" && exam.cursor < exam.items.length - 1) {
    exam.cursor += 1;
    reviseApi.render();
  } else if (act === "exam-jump") {
    const idx = Number(btn.dataset.idx);
    if (Number.isInteger(idx) && idx >= 0 && idx < exam.items.length) {
      exam.cursor = idx;
      reviseApi.render();
    }
  } else if (act === "exam-submit") {
    const unanswered = exam.items.filter((it) => it.pickedPos == null).length;
    if (exam.mode === "timed" && unanswered > 0 && !exam.confirmSubmit) {
      exam.confirmSubmit = true;
      reviseApi.render();
      return;
    }
    finishExam("user");
  } else if (act === "exam-submit-confirm") {
    finishExam("user");
  } else if (act === "exam-submit-cancel") {
    exam.confirmSubmit = false;
    reviseApi.render();
  }
}

export function onExamKey(e) {
  const exam = R.exam;
  if (!exam || !exam.items.length) return;
  const item = exam.items[exam.cursor];
  if (e.key >= "1" && e.key <= "4") {
    if (exam.mode === "coach" && item.locked) return;
    e.preventDefault();
    const pos = Number(e.key) - 1;
    item.pickedPos = pos;
    item.struck = (item.struck || []).filter((s) => s !== pos);
    reviseApi.render();
  } else if (e.key === "ArrowLeft" && exam.cursor > 0) {
    e.preventDefault();
    exam.cursor -= 1;
    reviseApi.render();
  } else if (e.key === "ArrowRight" && exam.cursor < exam.items.length - 1) {
    e.preventDefault();
    exam.cursor += 1;
    reviseApi.render();
  } else if ((e.key === "f" || e.key === "F") && exam.mode === "timed") {
    e.preventDefault();
    item.flagged = !item.flagged;
    reviseApi.render();
  } else if (e.key === "Enter" && exam.mode === "coach" && !item.locked && item.pickedPos != null) {
    e.preventDefault();
    item.locked = true;
    const store = recordQuestionOutcome(loadExamStore(reviseApi.safeStorage()), item.question.id, item.pickedPos === item.correctPos);
    saveExamStore(reviseApi.safeStorage(), store);
    R.hooks?.onStudyDataChanged?.();
    reviseApi.render();
  }
}
