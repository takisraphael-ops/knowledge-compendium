import { escapeHtml, initDiagramZoom, renderNotes } from "./notes.js";
import { initPuzzles } from "./puzzle.js";
import { initExploded } from "./exploded.js";
import { wrapPanelAbbrs } from "./abbr.js";
import { domainsForVersion, SY0_VERSIONS } from "./cards.js";
import { loadStore, statsForCards, buildQueue, remainingNewToday, introducedTodayCount, getNewPerDay } from "./schedule.js";
import { R, reviseApi } from "./revise-state.js";

export function render() {
  const el = R.hooks.els.revise;
  if (!el || el.hidden) return;
  if (R.view === "mock" && R.mock && Date.now() >= R.mock.endsAt) {
    reviseApi.finishMock("time");
    return;
  }
  if (R.view === "exam" && R.exam?.mode === "timed" && !R.exam.finishedAt && Date.now() >= R.exam.endsAt) {
    reviseApi.finishExam?.("time");
    return;
  }
  if (R.view === "pbq" && !reviseApi.currentPbq()) {
    R.view = "hub";
    R.hubTab = "pbq";
  }
  if (R.view === "exam" && !R.exam) {
    R.view = "hub";
    R.hubTab = "exam";
  }
  if (R.view === "study") el.innerHTML = renderStudy();
  else if (R.view === "summary") el.innerHTML = renderSummary();
  else if (R.view === "mock") el.innerHTML = reviseApi.renderMock();
  else if (R.view === "mock-summary") el.innerHTML = reviseApi.renderMockSummary();
  else if (R.view === "mock-review") el.innerHTML = reviseApi.renderMockReview();
  else if (R.view === "pbq") el.innerHTML = reviseApi.renderPbq();
  else if (R.view === "exam") el.innerHTML = reviseApi.renderExamSession();
  else if (R.view === "exam-report") el.innerHTML = reviseApi.renderExamReport();
  else el.innerHTML = renderHub();
  initDiagramZoom(el);
  initPuzzles(el);
  initExploded(el);
  if (R.view === "pbq" || R.view === "exam" || R.view === "exam-report") {
    wrapPanelAbbrs(el.querySelector(".rev-study-body") || el, "cybersecurity");
  } else if (R.view === "study") {
    const card = R.queue[R.cursor];
    wrapPanelAbbrs(el.querySelector(".rev-study-body") || el, card?.branchSlug || "");
  } else if (R.view === "mock" || R.view === "mock-review") {
    const item = R.view === "mock" ? R.mock?.items?.[R.mock.cursor] : null;
    wrapPanelAbbrs(el.querySelector(".rev-study-body") || el, item?.card?.branchSlug || "");
  }
  if (R.view === "mock") reviseApi.ensureMockTimer();
  else reviseApi.stopMockTimer();
  if (R.view === "exam" && R.exam?.mode === "timed") reviseApi.ensureExamTimer?.();
  else reviseApi.stopExamTimer?.();
  if (R.view === "study" && R.session?.kind === "weak-spot") reviseApi.ensureDrillTimer();
  else reviseApi.stopDrillTimer();
}

export function renderHub() {
  if (R.hubTab === "pbq") return reviseApi.renderPbqHub();
  if (R.hubTab === "readiness") return reviseApi.renderReadinessHub();
  if (R.hubTab === "exam") return reviseApi.renderExamHub();
  R.store = R.store || loadStore();
  const st = reviseApi.appState();
  const { cards, failures } = reviseApi.currentCatalog();
  const stats = statsForCards(R.store, cards);
  const remain = remainingNewToday(R.store);
  const intro = introducedTodayCount(R.store);
  const cap = getNewPerDay(R.store);
  const queueLen = buildQueue(R.store, cards).length;
  const branches = st.subjects || [];
  const sections = reviseApi.sectionOptions();
  const showDomains = reviseApi.cyberSelected();

  const branchBoxes = branches.map((s) => {
    const on = R.scope.branchIds.includes(s.rootId);
    return `<label class="rev-check">
      <input type="checkbox" data-act="branch" value="${escapeHtml(s.rootId)}" ${on ? "checked" : ""}>
      <span>${escapeHtml(s.title)}</span>
    </label>`;
  }).join("");

  let sectionHtml = "";
  if (sections.length) {
    let lastBranch = "";
    const bits = [];
    for (const sec of sections) {
      if (sec.branchId !== lastBranch) {
        lastBranch = sec.branchId;
        bits.push(`<div class="rev-sec-label">${escapeHtml(sec.branchTitle)}</div>`);
      }
      const on = R.scope.sectionIds.includes(sec.id);
      bits.push(`<label class="rev-check">
        <input type="checkbox" data-act="section" value="${escapeHtml(sec.id)}" ${on ? "checked" : ""}>
        <span>${escapeHtml(sec.title)}</span>
      </label>`);
    }
    sectionHtml = `<div class="rev-fieldset">
      <div class="rev-legend">Sections <span class="rev-hint">(optional — none means the whole branch)</span></div>
      <div class="rev-checks rev-checks-sections">${bits.join("")}</div>
    </div>`;
  }

  let domainHtml = "";
  if (showDomains) {
    const ver = R.scope.examVersion === "701" ? "701" : "801";
    const activeDomains = domainsForVersion(ver);
    const verBtns = Object.entries(SY0_VERSIONS).map(([k, v]) => `
      <label class="rev-ver ${ver === k ? "on" : ""}">
        <input type="radio" name="rev-exam-ver" data-act="exam-ver" value="${k}" ${ver === k ? "checked" : ""}>
        <span>${escapeHtml(v.label)}</span>
      </label>`).join("");
    const boxes = activeDomains.map((d) => {
      const on = R.scope.domainIds.includes(d.id);
      return `<label class="rev-check">
        <input type="checkbox" data-act="domain" value="${escapeHtml(d.id)}" ${on ? "checked" : ""}>
        <span>${escapeHtml(d.label)}</span>
      </label>`;
    }).join("");
    domainHtml = `<div class="rev-fieldset">
      <div class="rev-legend">Security+ domains <span class="rev-ver-switch" role="radiogroup" aria-label="Security+ exam version">${verBtns}</span> <span class="rev-hint">(optional study grouping of Cyber sections with official exam weights)</span></div>
      <div class="rev-checks">${boxes}</div>
    </div>`;
  }

  const startLabel = queueLen ? `Start session · ${queueLen} card${queueLen === 1 ? "" : "s"}` : "Nothing due right now";
  const failNote = failures.length
    ? `<p class="rev-warn">${failures.length} practice page${failures.length === 1 ? "" : "s"} could not be parsed and were skipped.</p>`
    : "";

  return `<div class="rev-page">
    <div class="rev-top">
      <button type="button" class="rev-back" data-act="leave" aria-label="Back to the map">Back</button>
      <div class="rev-top-title">
        <h1>Revise</h1>
        <p class="rev-kicker">Flashcards, key points, practice questions, and performance-based scenarios.</p>
      </div>
    </div>
    <div class="rev-body">
      ${revTabs()}
      <div id="rev-tab-panel" role="tabpanel" aria-labelledby="rev-tab-study">
      <section class="rev-card-block">
        <h2>What to study</h2>
        <div class="rev-fieldset">
          <div class="rev-legend">Branches</div>
          <div class="rev-checks">${branchBoxes}</div>
        </div>
        ${sectionHtml}
        ${extraSectionNote()}
        ${domainHtml}
        <div class="rev-fieldset">
          <div class="rev-legend">Mode</div>
          <div class="rev-modes" role="radiogroup" aria-label="Revision mode">
            <label class="rev-mode ${R.scope.mode === "flashcards" ? "on" : ""}">
              <input type="radio" name="rev-mode" data-act="mode" value="flashcards" ${R.scope.mode === "flashcards" ? "checked" : ""}>
              <strong>Flashcards</strong>
              <span>Key terms and glossary terms. Term on the front, definition on the back.</span>
            </label>
            <label class="rev-mode ${R.scope.mode === "keypoints" ? "on" : ""}">
              <input type="radio" name="rev-mode" data-act="mode" value="keypoints" ${R.scope.mode === "keypoints" ? "checked" : ""}>
              <strong>Key points</strong>
              <span>The short revision box from each leaf. Topic on the front, the points on the back.</span>
            </label>
            <label class="rev-mode ${R.scope.mode === "practice" ? "on" : ""}">
              <input type="radio" name="rev-mode" data-act="mode" value="practice" ${R.scope.mode === "practice" ? "checked" : ""}>
              <strong>Practice questions</strong>
              <span>The existing questions from each topic’s Practice block.</span>
            </label>
          </div>
        </div>
      </section>

      ${reviseApi.renderMockLauncher(showDomains)}

      <section class="rev-card-block rev-session-start">
        <h2>This scope</h2>
        <dl class="rev-stats">
          <div><dt>Cards</dt><dd>${stats.total}</dd></div>
          <div><dt>Due today</dt><dd>${stats.due}</dd></div>
          <div><dt>New left today</dt><dd>${remain} <span class="rev-hint">of ${cap}</span></dd></div>
          <div><dt>Seen</dt><dd>${stats.seen}</dd></div>
          <div><dt>Mastered</dt><dd>${stats.mastered}</dd></div>
        </dl>
        ${failNote}
        <p class="rev-fine">New cards already introduced today: ${intro}. The daily new-card limit is shared across every scope. Mastered means last rated Good or Easy with an interval of at least 21 days.</p>
        <div class="rev-start-row">
          <label class="rev-new-limit">New cards per day
            <input id="rev-new-per-day" type="number" min="0" max="200" step="1" value="${cap}" data-act="new-per-day">
          </label>
          <button type="button" class="solid rev-start" data-act="start" ${queueLen ? "" : "disabled"}>${escapeHtml(startLabel)}</button>
        </div>
      </section>

      ${renderProgressBlocks(st, cards, stats)}

      <section class="rev-card-block" id="rev-progress-sync">
        <h2>Progress sync</h2>
        <p class="rev-fine">Move scheduling, mock history, bookmarks, recent topics, personal notes, quick captures, PBQ scores, and display preferences between devices. The compendium’s topic text is not included. Export is encrypted with this compendium’s passphrase unless you choose plain JSON.</p>
        <div class="rev-data-row rev-sync-row">
          <button type="button" class="tool" data-act="export">Export progress</button>
          <button type="button" class="tool" data-act="export-plain">Plain JSON</button>
          <button type="button" class="tool" data-act="import">Import progress</button>
          <button type="button" class="tool danger" data-act="reset">Reset scheduling</button>
        </div>
        ${typeof R.hooks.gistSyncHtml === "function" ? R.hooks.gistSyncHtml() : ""}
      </section>
      </div>
    </div>
  </div>`;
}

export function renderProgressBlocks(st, cards, scopeStats) {
  const byBranch = new Map();
  const bySection = new Map();
  const byDomain = new Map();
  for (const c of cards) {
    if (!byBranch.has(c.branchId)) byBranch.set(c.branchId, []);
    byBranch.get(c.branchId).push(c);
    if (c.sectionId) {
      if (!bySection.has(c.sectionId)) bySection.set(c.sectionId, []);
      bySection.get(c.sectionId).push(c);
    }
    if (c.domainId) {
      if (!byDomain.has(c.domainId)) byDomain.set(c.domainId, []);
      byDomain.get(c.domainId).push(c);
    }
  }

  const branchRows = (st.subjects || []).filter((s) => byBranch.has(s.rootId)).map((s) => {
    const stats = statsForCards(R.store, byBranch.get(s.rootId));
    return row(s.title, stats);
  });

  const sectionRows = [];
  for (const sub of st.subjects || []) {
    if (!byBranch.has(sub.rootId)) continue;
    const kids = st.index.children.get(sub.rootId) || [];
    for (const id of kids) {
      if (!bySection.has(id)) continue;
      const node = st.index.byId.get(id);
      const stats = statsForCards(R.store, bySection.get(id));
      sectionRows.push(row(node?.title || id, stats, sub.title));
    }
  }

  const ver = R.scope.examVersion === "701" ? "701" : "801";
  const verCode = (SY0_VERSIONS[ver] || SY0_VERSIONS["801"]).code;
  const domainRows = domainsForVersion(ver).filter((d) => byDomain.has(d.id)).map((d) => {
    const stats = statsForCards(R.store, byDomain.get(d.id));
    return row(d.label, stats);
  });

  const scopeReady = readinessPhrase(scopeStats);

  return `<section class="rev-card-block">
    <h2>Readiness</h2>
    <p class="rev-assess">${escapeHtml(scopeReady)}</p>
    <p class="rev-disclaimer">This is a self-assessment, not a predicted exam score. It is the share of cards you have already reviewed whose last rating was Good or Easy.</p>
    ${table("By branch", branchRows)}
    ${sectionRows.length ? table("By section", sectionRows, true) : ""}
    ${domainRows.length ? table(`By Security+ ${verCode} study grouping`, domainRows) : ""}
  </section>`;
}

export function readinessPhrase(stats) {
  if (!stats.reviewed) return "No cards in this scope have been rated yet.";
  const pct = Number.isInteger(stats.readiness) ? String(stats.readiness) : String(stats.readiness);
  return `Self-assessment: ${pct}% of reviewed cards in this scope were last rated Good or Easy (${stats.reviewedGoodEasy} of ${stats.reviewed}).`;
}

export function row(label, stats, group) {
  const ready = stats.readiness == null ? "—" : `${formatPct(stats.readiness)}%`;
  const groupCell = group ? `<td class="rev-muted">${escapeHtml(group)}</td>` : "";
  return `<tr>
    ${groupCell}
    <th scope="row">${escapeHtml(label)}</th>
    <td>${stats.total}</td>
    <td>${stats.seen}</td>
    <td>${stats.mastered}</td>
    <td>${stats.due}</td>
    <td>${ready}</td>
  </tr>`;
}

export function formatPct(n) {
  if (n == null) return "—";
  return Number.isInteger(n) ? String(n) : String(n);
}

export function table(title, rows, grouped = false) {
  if (!rows.length) return "";
  return `<h3 class="rev-sub">${escapeHtml(title)}</h3>
    <div class="rev-table-wrap" role="region" aria-label="Table">
      <table class="rev-table">
        <thead>
          <tr>
            ${grouped ? "<th>Branch</th>" : ""}
            <th>Scope</th>
            <th>Cards</th>
            <th>Seen</th>
            <th>Mastered</th>
            <th>Due</th>
            <th>Self-assess</th>
          </tr>
        </thead>
        <tbody>${rows.join("")}</tbody>
      </table>
    </div>`;
}

export function faceHtml(text) {
  const src = String(text || "").trim();
  if (!src) return "";
  try {
    return `<div class="rev-prose">${renderNotes(src)}</div>`;
  } catch {
    return `<div class="rev-prose"><p>${escapeHtml(src)}</p></div>`;
  }
}

export function renderStudy() {
  const card = R.queue[R.cursor];
  if (!card) return renderSummary();
  const total = R.queue.length;
  const n = R.cursor + 1;
  const kind = card.kind === "q" ? "Practice" : card.kind === "k" ? "Key points" : "Flashcard";
  const grade = R.revealed ? `
    <div class="rev-grades" role="group" aria-label="How well did you know this?">
      <button type="button" class="rev-grade g-again" data-act="grade" data-grade="again"><strong>Again</strong><span>1 · soon</span></button>
      <button type="button" class="rev-grade g-hard" data-act="grade" data-grade="hard"><strong>Hard</strong><span>2 · short step</span></button>
      <button type="button" class="rev-grade g-good" data-act="grade" data-grade="good"><strong>Good</strong><span>3 · on track</span></button>
      <button type="button" class="rev-grade g-easy" data-act="grade" data-grade="easy"><strong>Easy</strong><span>4 · later</span></button>
    </div>` : `<button type="button" class="solid rev-reveal" data-act="reveal">Show answer</button>`;

  const backLabel = card.kind === "k" ? "Key points" : "Answer";
  const back = R.revealed ? `<div class="rev-face rev-answer"><div class="rev-face-label">${backLabel}</div>${faceHtml(card.back)}</div>` : "";

  const backAct = R.session?.returnTab === "readiness" ? "to-readiness" : "to-hub";
  const clock = R.session?.kind === "weak-spot"
    ? `<div class="ready-clock${R.session.timeUp ? " is-low" : ""}" data-drill-clock role="timer" aria-label="Five minute drill">${R.session.timeUp ? "0:00" : reviseApi.formatClock((R.session.endsAt || 0) - Date.now())}</div>`
    : "";
  const timeNote = R.session?.kind === "weak-spot"
    ? `<p class="ready-timeup" data-drill-note ${R.session.timeUp ? "" : "hidden"}>Time is up. Finish this card. The next one will not start.</p>`
    : "";
  return `<div class="rev-page rev-study">
    <div class="rev-top">
      <button type="button" class="rev-back" data-act="${backAct}" aria-label="${backAct === "to-readiness" ? "Back to readiness" : "Back to revision options"}">Back</button>
      <div class="rev-top-title">
        <h1>${escapeHtml(kind)}</h1>
        <p class="rev-kicker">${n} of ${total} · ${escapeHtml(scopeLabel())}</p>
      </div>
      ${clock}
    </div>
    <div class="rev-progress-bar" aria-hidden="true"><span style="width:${Math.round(((n - 1) / total) * 100)}%"></span></div>
    ${timeNote}
    <div class="rev-body rev-study-body">
      <article class="rev-flash">
        <p class="rev-source">${escapeHtml(card.branchTitle || "")} · ${escapeHtml(card.title || "")}</p>
        <div class="rev-face rev-front">
          <div class="rev-face-label">${card.kind === "t" ? "Term" : card.kind === "k" ? "Topic" : "Question"}</div>
          ${card.kind === "t" || card.kind === "k" ? `<h2 class="rev-term">${escapeHtml(card.front)}</h2>` : faceHtml(card.front)}
        </div>
        ${back}
      </article>
      ${grade}
      <button type="button" class="rev-open-topic" data-act="open-topic" data-id="${escapeHtml(card.nodeId)}">Open topic</button>
      <p class="rev-keys">Keyboard: Space shows the answer, then 1 Again, 2 Hard, 3 Good, 4 Easy.</p>
    </div>
  </div>`;
}

export function scopeLabel() {
  if (R.session?.kind === "weak-spot") return "5-min weak-spot drill";
  if (R.session?.kind === "objective") return R.session.objectiveTitle || "Objective drill";
  if (R.session?.dueOnly) return "Due today";
  const st = reviseApi.appState();
  const names = (st.subjects || []).filter((s) => R.scope.branchIds.includes(s.rootId)).map((s) => s.title);
  const mode = R.scope.mode === "practice" ? "Practice" : R.scope.mode === "keypoints" ? "Key points" : "Flashcards";
  if (names.length <= 2) return `${mode} · ${names.join(", ") || "this scope"}`;
  return `${mode} · ${names.length} branches`;
}

export function renderSummary() {
  const done = R.session?.done || [];
  const total = done.length;
  const goodEasy = done.filter((d) => d.grade === "good" || d.grade === "easy").length;
  const pct = total ? Math.round((100 * goodEasy) / total) : 0;
  const counts = { again: 0, hard: 0, good: 0, easy: 0 };
  for (const d of done) counts[d.grade] += 1;
  const { cards } = reviseApi.currentCatalog();
  const leftover = buildQueue(R.store, cards).length;
  const backAct = R.session?.returnTab === "readiness" ? "to-readiness" : "to-hub";
  const backLabel = R.session?.returnTab === "readiness" ? "Back to readiness" : "Back to options";
  const heading = R.session?.kind === "weak-spot" ? "5-minute drill" : R.session?.kind === "objective" ? "Objective drill" : "Session summary";
  const planned = R.session?.planned || total;
  const drillNote = R.session?.kind === "weak-spot"
    ? `<p class="rev-assess">${R.session.timeUp ? "The five minutes ended, including the card you just finished." : `You finished all ${planned} cards in this drill set.`}</p>`
    : "";

  return `<div class="rev-page">
    <div class="rev-top">
      <button type="button" class="rev-back" data-act="${backAct}" aria-label="${escapeHtml(backLabel)}">Back</button>
      <div class="rev-top-title">
        <h1>${escapeHtml(heading)}</h1>
        <p class="rev-kicker">${escapeHtml(scopeLabel())}</p>
      </div>
    </div>
    <div class="rev-body">
      <section class="rev-card-block">
        <p class="rev-summary-hero">${total} card${total === 1 ? "" : "s"} reviewed</p>
        ${drillNote}
        <p class="rev-assess">${total ? `You rated ${pct}% Good or Easy (${goodEasy} of ${total}).` : "No cards were rated in this session."}</p>
        <p class="rev-disclaimer">This is a self-assessment of the cards you just rated, not a predicted exam score.</p>
        <dl class="rev-stats">
          <div><dt>Again</dt><dd>${counts.again}</dd></div>
          <div><dt>Hard</dt><dd>${counts.hard}</dd></div>
          <div><dt>Good</dt><dd>${counts.good}</dd></div>
          <div><dt>Easy</dt><dd>${counts.easy}</dd></div>
        </dl>
        <div class="rev-start-row">
          <button type="button" class="solid" data-act="${backAct}">${escapeHtml(backLabel)}</button>
          ${!R.session?.dueOnly && !R.session?.returnTab && leftover ? `<button type="button" class="tool" data-act="start">Study ${leftover} more due</button>` : ""}
        </div>
      </section>
    </div>
  </div>`;
}

export function extraSectionNote() {
  const known = new Set(reviseApi.sectionOptions().map((s) => s.id));
  const extras = (R.scope.sectionIds || []).filter((id) => !known.has(id));
  if (!extras.length) return "";
  const st = reviseApi.appState();
  const chips = extras.map((id) => {
    const title = st.index?.byId.get(id)?.title || id;
    return `<button type="button" class="rev-focus-chip" data-act="clear-section" data-id="${escapeHtml(id)}">${escapeHtml(title)} <span aria-hidden="true">×</span></button>`;
  }).join("");
  return `<p class="rev-focus">Limited to ${chips}</p>`;
}

export function examVersionControl() {
  const ver = R.scope.examVersion === "701" ? "701" : "801";
  return Object.entries(SY0_VERSIONS).map(([k, v]) => `
    <label class="rev-ver ${ver === k ? "on" : ""}">
      <input type="radio" name="rev-exam-ver" data-act="exam-ver" value="${k}" ${ver === k ? "checked" : ""}>
      <span>${escapeHtml(v.label)}</span>
    </label>`).join("");
}

export function revTabs() {
  const current = R.hubTab === "pbq" ? "pbq" : R.hubTab === "readiness" ? "readiness" : R.hubTab === "exam" ? "exam" : "study";
  const tabs = [
    ["study", "Study", "rev-tab-study"],
    ["readiness", "Readiness", "rev-tab-readiness"],
    ["pbq", "PBQs", "rev-tab-pbq"],
    ["exam", "Mock Exam", "rev-tab-exam"],
  ];
  return `<div class="rev-tabs" role="tablist" aria-label="Revise">
    ${tabs.map(([id, label, tabId]) => {
      const on = current === id;
      return `<button type="button" class="rev-tab ${on ? "on" : ""}" role="tab" id="${tabId}" aria-selected="${on ? "true" : "false"}" aria-controls="rev-tab-panel" data-act="hub-tab" data-tab="${id}">${label}</button>`;
    }).join("")}
  </div>`;
}

export function domainFilterHtml() {
  const ver = R.scope.examVersion === "701" ? "701" : "801";
  const boxes = domainsForVersion(ver).map((d) => {
    const on = R.scope.domainIds.includes(d.id);
    return `<label class="rev-check">
      <input type="checkbox" data-act="domain" value="${escapeHtml(d.id)}" ${on ? "checked" : ""}>
      <span>${escapeHtml(d.label)}</span>
    </label>`;
  }).join("");
  return `<div class="rev-fieldset">
    <div class="rev-legend">Security+ domains <span class="rev-ver-switch" role="radiogroup" aria-label="Security+ exam version">${examVersionControl()}</span> <span class="rev-hint">(optional — none means every domain)</span></div>
    <div class="rev-checks">${boxes}</div>
  </div>`;
}
