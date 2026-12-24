import { escapeHtml } from "./notes.js";
import { allocateMockQuestions, collectCards, domainsForVersion, MOCK_EXAMS, SY0_VERSIONS } from "./cards.js";
import { loadStore, buildQueue } from "./schedule.js";
import { PASS_PCT, appendMockAttempt, historySummary, loadMockHistory, makeAttemptId, saveMockHistory, weakestDomain } from "./progress.js";
import { R, reviseApi } from "./revise-state.js";

export function renderMockLauncher(showDomains) {
  const cyber = reviseApi.cyberSubject();
  if (!cyber) return "";
  const ver = R.scope.examVersion === "701" ? "701" : "801";
  const meta = SY0_VERSIONS[ver] || SY0_VERSIONS["801"];
  const buttons = MOCK_EXAMS.map((exam) => `
    <button type="button" class="rev-mock-len" data-act="mock-start" data-len="${exam.id}">
      <strong>${escapeHtml(exam.label)}</strong>
      <span>${exam.questions} Qs · ${exam.minutes} min</span>
    </button>`).join("");
  const versionLine = showDomains
    ? `<p class="rev-fine">Draws practice questions, then flashcards, in the <strong>${escapeHtml(meta.code)}</strong> domain weights selected above.</p>`
    : `<div class="rev-legend">Exam version <span class="rev-ver-switch" role="radiogroup" aria-label="Security+ exam version">${reviseApi.examVersionControl()}</span></div>
       <p class="rev-fine">Questions are drawn in the official <strong>${escapeHtml(meta.code)}</strong> domain weights. Practice questions are used first, then flashcards if a domain runs short.</p>`;
  return `<section class="rev-card-block rev-mock-launch">
    <h2>Security+ Mock Exam</h2>
    ${versionLine}
    <div class="rev-mock-lengths">${buttons}</div>
    <p class="rev-fine">A mock stays in this session. It does not change your spaced-repetition schedule. Passing line used here: ${PASS_PCT}% (750 out of 900). Finished attempts are saved on this device.</p>
    ${renderMockHistory(ver)}
  </section>`;
}

export function shuffleCopy(list) {
  const copy = list.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export function startMock(lengthId) {
  const preset = MOCK_EXAMS.find((exam) => exam.id === lengthId) || MOCK_EXAMS[0];
  const cyber = reviseApi.cyberSubject();
  if (!cyber) {
    R.hooks.toast?.("Security+ mock exams use the Cybersecurity branch.");
    return;
  }
  const ver = R.scope.examVersion === "701" ? "701" : "801";
  const domains = domainsForVersion(ver);
  const st = reviseApi.appState();
  const buckets = new Map();
  for (const domain of domains) {
    const filter = { branchIds: [cyber.rootId], sectionIds: [], domainIds: [domain.id] };
    const practice = collectCards(st.index, st.subjects, { ...filter, mode: "practice" }).cards;
    const terms = collectCards(st.index, st.subjects, { ...filter, mode: "flashcards" }).cards;
    buckets.set(domain.id, { practice, terms });
  }
  const available = {};
  for (const domain of domains) {
    const bucket = buckets.get(domain.id);
    available[domain.id] = bucket.practice.length + bucket.terms.length;
  }
  const alloc = allocateMockQuestions(domains, preset.questions, available);
  const items = [];
  for (const row of alloc) {
    const bucket = buckets.get(row.id);
    const fromPractice = Math.min(bucket.practice.length, row.drawn);
    const fromTerms = Math.max(0, row.drawn - fromPractice);
    const chosen = [
      ...shuffleCopy(bucket.practice).slice(0, fromPractice),
      ...shuffleCopy(bucket.terms).slice(0, fromTerms),
    ];
    for (const card of chosen) {
      items.push({
        card,
        domainId: row.id,
        domainLabel: row.label,
        flagged: false,
        revealed: false,
        grade: null,
      });
    }
  }
  if (!items.length) {
    R.hooks.toast?.("No practice questions or flashcards are available for this exam version.");
    return;
  }
  const ordered = shuffleCopy(items);
  const code = (SY0_VERSIONS[ver] || SY0_VERSIONS["801"]).code;
  const drawn = items.length;
  const mix = alloc.map((row, i) => `${i + 1}:${row.drawn}`).join(" · ");
  const note = (drawn < preset.questions
    ? `Drew ${drawn} of ${preset.questions} — only ${drawn} practice and flashcard items were available.`
    : `Drew ${drawn} questions to the ${code} domain weights.`) + ` By domain: ${mix}.`;
  R.mock = {
    lengthId: preset.id,
    label: preset.label,
    minutes: preset.minutes,
    requested: preset.questions,
    version: ver,
    code,
    note,
    alloc,
    endsAt: Date.now() + preset.minutes * 60 * 1000,
    items: ordered,
    cursor: 0,
    endedBecause: null,
    historyId: makeAttemptId(),
    startedAt: Date.now(),
    finishedAt: 0,
    saved: false,
  };
  R.view = "mock";
  reviseApi.render();
  if (R.hooks.els.revise) R.hooks.els.revise.scrollTop = 0;
}

export function formatClock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function stopMockTimer() {
  if (R.mockTimer) {
    clearInterval(R.mockTimer);
    R.mockTimer = 0;
  }
}

export function stopDrillTimer() {
  if (R.drillTimer) {
    clearInterval(R.drillTimer);
    R.drillTimer = 0;
  }
}

export function ensureDrillTimer() {
  if (R.drillTimer || R.view !== "study" || R.session?.kind !== "weak-spot") return;
  R.drillTimer = setInterval(tickDrillClock, 250);
}

export function tickDrillClock() {
  if (R.view !== "study" || R.session?.kind !== "weak-spot") {
    stopDrillTimer();
    return;
  }
  const left = (R.session.endsAt || 0) - Date.now();
  const el = R.hooks?.els?.revise?.querySelector("[data-drill-clock]");
  if (left <= 0) {
    R.session.timeUp = true;
    if (el) {
      el.textContent = "0:00";
      el.classList.add("is-low");
    }
    const note = R.hooks?.els?.revise?.querySelector("[data-drill-note]");
    if (note) note.hidden = false;
    stopDrillTimer();
    return;
  }
  if (el) {
    const next = formatClock(left);
    if (el.textContent !== next) el.textContent = next;
    el.classList.toggle("is-low", left <= 60 * 1000);
  }
}

export function ensureMockTimer() {
  if (R.mockTimer || R.view !== "mock" || !R.mock) return;
  R.mockTimer = setInterval(tickMockClock, 250);
}

export function tickMockClock() {
  if (R.view !== "mock" || !R.mock) {
    stopMockTimer();
    return;
  }
  const left = R.mock.endsAt - Date.now();
  const el = R.hooks?.els?.revise?.querySelector("[data-mock-clock]");
  if (el) {
    const next = formatClock(left);
    if (el.textContent !== next) el.textContent = next;
    el.classList.toggle("is-low", left <= 60 * 1000);
  }
  if (left <= 0) finishMock("time");
}

export function mockItem() {
  return R.mock?.items?.[R.mock.cursor] || null;
}

export function renderMock() {
  const item = mockItem();
  if (!R.mock || !item) return renderMockSummary();
  const total = R.mock.items.length;
  const n = R.mock.cursor + 1;
  const card = item.card;
  const flagged = R.mock.items.filter((row) => row.flagged).length;
  const backLabel = card.kind === "k" ? "Key points" : "Answer";
  const back = item.revealed
    ? `<div class="rev-face rev-answer"><div class="rev-face-label">${backLabel}</div>${reviseApi.faceHtml(card.back)}</div>`
    : "";
  const grades = item.revealed
    ? `<div class="rev-mock-grades" role="group" aria-label="Grade this question">
        <button type="button" class="rev-mock-grade got${item.grade === "got" ? " on" : ""}" data-act="mock-grade" data-grade="got">Got it</button>
        <button type="button" class="rev-mock-grade missed${item.grade === "missed" ? " on" : ""}" data-act="mock-grade" data-grade="missed">Missed it</button>
      </div>`
    : `<button type="button" class="solid rev-reveal" data-act="mock-reveal">Show answer</button>`;
  const front = card.kind === "t" || card.kind === "k"
    ? `<h2 class="rev-term">${escapeHtml(card.front)}</h2>`
    : reviseApi.faceHtml(card.front);
  const faceLabel = card.kind === "t" ? "Term" : card.kind === "k" ? "Topic" : "Question";
  return `<div class="rev-page rev-study">
    <div class="rev-top">
      <button type="button" class="rev-back" data-act="to-hub">Back</button>
      <div class="rev-top-title">
        <h1>${escapeHtml(R.mock.code)} mock</h1>
        <p class="rev-kicker">${escapeHtml(R.mock.label)} · Q ${n} / ${total}</p>
      </div>
      <div class="rev-mock-clock" data-mock-clock role="timer" aria-live="off">${formatClock(R.mock.endsAt - Date.now())}</div>
    </div>
    <div class="rev-progress-bar" aria-hidden="true"><span style="width:${Math.round(((n - 1) / total) * 100)}%"></span></div>
    <p class="rev-fine">${escapeHtml(R.mock.note)}</p>
    <div class="rev-body rev-study-body">
      <article class="rev-flash">
        <p class="rev-source">${escapeHtml(item.domainLabel)} · ${escapeHtml(card.title || "")}</p>
        <div class="rev-face rev-front">
          <div class="rev-face-label">${faceLabel}</div>
          ${front}
        </div>
        ${back}
      </article>
      <div class="rev-mock-tools">
        <button type="button" class="rev-flag${item.flagged ? " on" : ""}" data-act="mock-flag" aria-pressed="${item.flagged ? "true" : "false"}">${item.flagged ? "★ Flagged" : "☆ Flag for review"}</button>
        <span class="rev-fine">${flagged ? `${flagged} flagged` : ""}</span>
      </div>
      ${grades}
      <div class="rev-mock-nav">
        <button type="button" class="tool" data-act="mock-prev" ${R.mock.cursor === 0 ? "disabled" : ""}>Previous</button>
        <button type="button" class="tool" data-act="mock-next" ${R.mock.cursor >= total - 1 ? "disabled" : ""}>Next</button>
        <button type="button" class="solid" data-act="mock-end">Finish mock</button>
      </div>
      <p class="rev-keys">Space shows the answer. G got it, M missed it, F flags. Arrows move between questions.</p>
    </div>
  </div>`;
}

export function mockScore() {
  const items = R.mock?.items || [];
  const total = items.length;
  const got = items.filter((item) => item.grade === "got").length;
  const missed = items.filter((item) => item.grade === "missed").length;
  const unanswered = items.filter((item) => !item.grade).length;
  const flagged = items.filter((item) => item.flagged).length;
  const pct = total ? Math.round((100 * got) / total) : 0;
  return { total, got, missed, unanswered, flagged, pct, passed: pct >= 83 };
}

export function renderMockSummary() {
  if (!R.mock) return reviseApi.renderHub();
  ensureMockSaved();
  const score = mockScore();
  const weak = weakestDomain(mockDomainStats());
  const verdict = score.total
    ? (score.passed
      ? `${score.pct}% is at or above the 83% line (750 out of 900).`
      : `${score.pct}% is below the 83% line (750 out of 900).`)
    : "No questions were in this mock.";
  const timeBits = [];
  if (R.mock.endedBecause === "time") timeBits.push("Time ran out.");
  if (score.unanswered) timeBits.push("Unanswered questions count as missed.");
  const timeNote = timeBits.length ? ` ${timeBits.join(" ")}` : "";
  const rows = (R.mock.alloc || []).map((row) => {
    const group = R.mock.items.filter((item) => item.domainId === row.id);
    const correct = group.filter((item) => item.grade === "got").length;
    const n = group.length;
    const pct = n ? `${Math.round((100 * correct) / n)}%` : "—";
    return `<tr>
      <th scope="row">${escapeHtml(row.label)}</th>
      <td>${correct}</td>
      <td>${n}</td>
      <td>${pct}</td>
    </tr>`;
  }).join("");
  const reviewN = score.missed + score.unanswered;
  return `<div class="rev-page">
    <div class="rev-top">
      <button type="button" class="rev-back" data-act="to-hub">Back</button>
      <div class="rev-top-title">
        <h1>Mock summary</h1>
        <p class="rev-kicker">${escapeHtml(R.mock.code)} · ${escapeHtml(R.mock.label)}</p>
      </div>
    </div>
    <div class="rev-body">
      <section class="rev-card-block">
        <p class="rev-summary-hero ${score.passed ? "rev-pass" : "rev-fail"}">${score.pct}%</p>
        <p class="rev-assess">${score.passed ? "Estimated pass." : "Not at the passing line yet."} ${escapeHtml(verdict)}</p>
        <p class="rev-disclaimer">This is a self-check on the questions in this mock, not an official CompTIA score. Security+ is scored from 100 to 900, and 750 is the published passing score, about 83%.${escapeHtml(timeNote)}</p>
        <p class="rev-fine">${escapeHtml(R.mock.note)}</p>
        <dl class="rev-stats">
          <div><dt>Correct</dt><dd>${score.got}</dd></div>
          <div><dt>Missed</dt><dd>${score.missed}</dd></div>
          <div><dt>Unanswered</dt><dd>${score.unanswered}</dd></div>
          <div><dt>Flagged</dt><dd>${score.flagged}</dd></div>
        </dl>
        <h3 class="rev-sub">By domain</h3>
        <div class="rev-table-wrap" role="region" aria-label="Table">
          <table class="rev-table">
            <thead>
              <tr><th>Domain</th><th>Correct</th><th>Questions</th><th>Score</th></tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
        <div class="rev-start-row">
          <button type="button" class="solid" data-act="to-hub">Back to options</button>
          ${weak ? `<button type="button" class="solid" data-act="drill" data-domain="${escapeHtml(weak.id)}" data-exam="${R.mock.version === "701" ? "701" : "801"}">Drill weakest domain</button>` : ""}
          <button type="button" class="tool" data-act="mock-review" ${reviewN ? "" : "disabled"}>Review missed${reviewN ? ` (${reviewN})` : ""}</button>
        </div>
        ${weak ? `<p class="rev-fine">Lowest domain on this mock: ${escapeHtml(weak.label)} (${weak.pct}%).</p>` : ""}
      </section>
    </div>
  </div>`;
}

export function renderMockReview() {
  if (!R.mock) return reviseApi.renderHub();
  const missed = R.mock.items.filter((item) => item.grade !== "got");
  const blocks = missed.map((item) => {
    const card = item.card;
    const status = item.grade === "missed" ? "Missed" : "Unanswered";
    const front = card.kind === "t" || card.kind === "k"
      ? `<h2 class="rev-term">${escapeHtml(card.front)}</h2>`
      : reviseApi.faceHtml(card.front);
    return `<article class="rev-flash rev-mock-miss">
      <p class="rev-source">${escapeHtml(status)} · ${escapeHtml(item.domainLabel)} · ${escapeHtml(card.title || "")}</p>
      ${front}
      <div class="rev-face rev-answer"><div class="rev-face-label">Answer</div>${reviseApi.faceHtml(card.back)}</div>
      <button type="button" class="rev-open-topic" data-act="open-topic" data-id="${escapeHtml(card.nodeId)}">Open topic</button>
    </article>`;
  }).join("");
  return `<div class="rev-page">
    <div class="rev-top">
      <button type="button" class="rev-back" data-act="mock-summary">Summary</button>
      <div class="rev-top-title">
        <h1>Missed items</h1>
        <p class="rev-kicker">${missed.length} question${missed.length === 1 ? "" : "s"} to look through again</p>
      </div>
    </div>
    <div class="rev-body rev-study-body">
      ${blocks || `<p class="rev-fine">Nothing missed.</p>`}
      <div class="rev-start-row">
        <button type="button" class="solid" data-act="mock-summary">Back to summary</button>
      </div>
    </div>
  </div>`;
}

export function revealMock() {
  const item = mockItem();
  if (!item || item.revealed) return;
  item.revealed = true;
  reviseApi.render();
}

export function gradeMock(grade) {
  const item = mockItem();
  if (!item || !item.revealed) return;
  if (grade !== "got" && grade !== "missed") return;
  item.grade = grade;
  reviseApi.render();
}

export function toggleMockFlag() {
  const item = mockItem();
  if (!item) return;
  item.flagged = !item.flagged;
  reviseApi.render();
}

export function stepMock(dir) {
  if (!R.mock?.items?.length) return;
  const next = R.mock.cursor + dir;
  if (next < 0 || next >= R.mock.items.length) return;
  R.mock.cursor = next;
  reviseApi.render();
  if (R.hooks.els.revise) R.hooks.els.revise.scrollTop = 0;
}

export function finishMock(reason) {
  if (!R.mock || R.view === "mock-summary" || R.view === "mock-review") return;
  stopMockTimer();
  R.mock.endedBecause = reason === "time" ? "time" : "user";
  if (!R.mock.finishedAt) R.mock.finishedAt = Date.now();
  R.view = "mock-summary";
  reviseApi.render();
  if (R.hooks.els.revise) R.hooks.els.revise.scrollTop = 0;
}

/** Per-topic results for this mock: each question's source topic (card nodeId). */
export function mockTopicStats() {
  const byId = new Map();
  for (const item of R.mock?.items || []) {
    const id = item.card?.nodeId;
    if (!id) continue;
    const row = byId.get(id) || { id, correct: 0, total: 0 };
    row.total += 1;
    if (item.grade === "got") row.correct += 1;
    byId.set(id, row);
  }
  return [...byId.values()];
}

export function mockDomainStats() {
  return (R.mock?.alloc || []).map((row) => {
    const group = (R.mock.items || []).filter((item) => item.domainId === row.id);
    const correct = group.filter((item) => item.grade === "got").length;
    const total = group.length;
    return {
      id: row.id,
      label: row.label,
      correct,
      total,
      pct: total ? Math.round((100 * correct) / total) : 0,
    };
  }).filter((row) => row.total > 0);
}

export function ensureMockSaved() {
  if (!R.mock || R.mock.saved) return;
  if (!R.mock.finishedAt) R.mock.finishedAt = Date.now();
  const score = mockScore();
  const attempt = {
    id: R.mock.historyId || makeAttemptId(),
    date: new Date(R.mock.finishedAt).toISOString(),
    examVersion: R.mock.version === "701" ? "701" : "801",
    length: R.mock.requested || score.total,
    total: score.total,
    correct: score.got,
    pct: score.pct,
    passed: score.pct >= PASS_PCT,
    durationSec: Math.max(0, Math.round((R.mock.finishedAt - (R.mock.startedAt || R.mock.finishedAt)) / 1000)),
    domains: mockDomainStats(),
    topics: mockTopicStats(),
  };
  if (!attempt.total) {
    R.mock.saved = true;
    return;
  }
  try {
    saveMockHistory(appendMockAttempt(loadMockHistory(reviseApi.safeStorage()), attempt), reviseApi.safeStorage());
  } catch {
    return;
  }
  R.mock.saved = true;
  R.hooks.onStudyDataChanged?.();
}

export function renderMockHistory(ver) {
  const summary = historySummary(loadMockHistory(reviseApi.safeStorage()), ver);
  if (!summary) return "";
  const code = (SY0_VERSIONS[ver] || SY0_VERSIONS["801"]).code;
  const shown = R.historyExpanded ? summary.attempts : summary.attempts.slice(0, 6);
  const more = summary.attempts.length - shown.length;
  const weakestNote = summary.weakest
    ? `<p class="rev-fine">Weakest domain across these ${escapeHtml(code)} attempts: ${escapeHtml(summary.weakest.label)} (${summary.weakest.pct}%).</p>`
    : "";
  const trend = [...summary.attempts].reverse().slice(-8).map((attempt) => {
    const cls = attempt.passed ? "mock-pass" : "mock-fail";
    return `<span class="mock-trend-score ${cls}">${attempt.pct}%</span>`;
  }).join("");
  return `<div class="mock-history">
    <h3 class="rev-sub">Mock history</h3>
    <dl class="rev-stats mock-stats">
      <div><dt>Latest</dt><dd>${summary.latest.pct}%</dd></div>
      <div><dt>Best</dt><dd>${summary.best.pct}%</dd></div>
      <div><dt>Average</dt><dd>${summary.average}%</dd></div>
      <div><dt>Attempts</dt><dd>${summary.count}</dd></div>
    </dl>
    <p class="mock-trend" aria-label="Recent scores, oldest to newest">${trend}</p>
    ${weakestNote}
    <div class="rev-data-row">
      ${summary.weakest ? `<button type="button" class="solid" data-act="drill" data-domain="${escapeHtml(summary.weakest.id)}" data-exam="${ver}">Drill weakest domain</button>` : ""}
      ${more > 0 ? `<button type="button" class="tool" data-act="history-more">Show all ${summary.count}</button>` : ""}
      ${R.historyExpanded && summary.attempts.length > 6 ? `<button type="button" class="tool" data-act="history-less">Show recent</button>` : ""}
      <button type="button" class="tool danger" data-act="clear-history">Clear history</button>
    </div>
    <div class="mock-attempts">${shown.map(renderMockAttempt).join("")}</div>
  </div>`;
}

export function renderMockAttempt(attempt) {
  const code = (SY0_VERSIONS[attempt.examVersion] || SY0_VERSIONS["801"]).code;
  const mark = attempt.passed
    ? `<span class="mock-pill mock-pass">Pass</span>`
    : `<span class="mock-pill mock-fail">Below pass</span>`;
  const domains = (attempt.domains || []).map((d) => `<li><span>${escapeHtml(d.label)}</span><span>${d.correct}/${d.total} (${d.pct}%)</span></li>`).join("");
  return `<details class="mock-attempt">
    <summary>
      <span class="mock-when">${escapeHtml(formatWhen(attempt.date))}</span>
      <span class="mock-badge">${escapeHtml(code)}</span>
      <span class="mock-score">${attempt.correct}/${attempt.total} (${attempt.pct}%)</span>
      ${mark}
    </summary>
    <p class="rev-fine">${formatDuration(attempt.durationSec)} · ${attempt.length} requested</p>
    ${domains ? `<ul class="mock-domains">${domains}</ul>` : ""}
  </details>`;
}

export function formatWhen(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso || "");
  try {
    return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch {
    return d.toISOString().slice(0, 16).replace("T", " ");
  }
}

export function formatDuration(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m <= 0) return `${r}s`;
  return `${m}m ${String(r).padStart(2, "0")}s`;
}

export function startDrill(domainId, examVersion) {
  const id = String(domainId || "");
  if (!id) return;
  if (R.view === "mock") {
    if (!confirmLeaveMock()) return;
  }
  stopMockTimer();
  R.mock = null;
  if (examVersion) reviseApi.writeExamVersion(examVersion);
  const cyber = reviseApi.cyberSubject();
  R.scope.mode = "practice";
  R.scope.sectionIds = [];
  R.scope.domainIds = [id];
  if (cyber) R.scope.branchIds = [cyber.rootId];
  reviseApi.persistScope();
  R.store = loadStore();
  const { cards } = reviseApi.currentCatalog();
  let next = buildQueue(R.store, cards);
  if (!next.length) next = shuffleCopy(cards).slice(0, 20);
  if (!next.length) {
    R.view = "hub";
    R.hooks.toast?.("No practice questions in that domain yet.");
    reviseApi.render();
    return;
  }
  R.queue = next;
  R.cursor = 0;
  R.revealed = false;
  R.session = { done: [], startedAt: Date.now(), drill: true };
  R.view = "study";
  reviseApi.markCurrentIntroduced();
  reviseApi.render();
  if (R.hooks.els.revise) R.hooks.els.revise.scrollTop = 0;
}

export function clearMockHistory() {
  const ok = window.confirm("Clear all mock exam history on this device? This cannot be undone.");
  if (!ok) return;
  saveMockHistory([], reviseApi.safeStorage());
  R.historyExpanded = false;
  R.hooks.onStudyDataChanged?.();
  if (R.view !== "hub") R.view = "hub";
  reviseApi.render();
  R.hooks.toast?.("Mock exam history cleared.");
}

export function confirmLeaveMock() {
  if (R.view === "exam" && R.exam?.mode === "timed" && !R.exam.finishedAt) {
    const ok = window.confirm("Leave this timed exam? Unsubmitted answers in this session will be discarded.");
    if (!ok) return false;
    reviseApi.stopExamTimer?.();
    R.exam = null;
    R.view = "hub";
    return true;
  }
  if (R.view !== "mock" || !R.mock) return true;
  const ok = window.confirm("Leave this mock exam? Answers in this session will be discarded.");
  if (!ok) return false;
  stopMockTimer();
  R.mock = null;
  R.view = "hub";
  return true;
}

export function onMockKey(e) {
  if (e.key === " " || e.code === "Space") {
    e.preventDefault();
    const item = mockItem();
    if (item && !item.revealed) revealMock();
    return;
  }
  if (e.key === "f" || e.key === "F") {
    e.preventDefault();
    toggleMockFlag();
    return;
  }
  if (e.key === "ArrowRight") {
    e.preventDefault();
    stepMock(1);
    return;
  }
  if (e.key === "ArrowLeft") {
    e.preventDefault();
    stepMock(-1);
    return;
  }
  const item = mockItem();
  if (!item?.revealed) return;
  if (e.key === "g" || e.key === "G") {
    e.preventDefault();
    gradeMock("got");
  } else if (e.key === "m" || e.key === "M") {
    e.preventDefault();
    gradeMock("missed");
  }
}
