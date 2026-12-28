import { escapeHtml, frameDiagramFigure, inline, sanitizeDiagramSvg } from "./notes.js";
import { formatPbqScore, gradePbq, loadPbqPack, loadPbqProgress, recordPbqAttempt, scenarioMatches, shuffledOrder } from "./pbq.js";
import { R, reviseApi, PBQ_TYPE_LABEL } from "./revise-state.js";

const PBQ_EXAM_OPTIONS = [
  { lens: "sy0-801", code: "SY0-801", label: "SY0-801" },
  { lens: "sy0-701", code: "SY0-701", label: "SY0-701" },
  { lens: "cs0-003", code: "CS0-003", label: "CS0-003" },
  { lens: "physics", code: "PHYSICS", label: "Physics" },
  { lens: "ai", code: "AI", label: "AI & ML" },
  { lens: "chemistry", code: "CHEMISTRY", label: "Chemistry" },
  { lens: "electrical", code: "ELECTRICAL", label: "Electrical" },
];

export function activePbqExam() {
  if (R.pbqTrack === "physics") return "PHYSICS";
  if (R.pbqTrack === "ai") return "AI";
  if (R.pbqTrack === "chemistry") return "CHEMISTRY";
  if (R.pbqTrack === "electrical") return "ELECTRICAL";
  if (R.lensChoice === "cs0-003") return "CS0-003";
  if (R.lensChoice === "sy0-701") return "SY0-701";
  if (R.lensChoice === "sy0-801") return "SY0-801";
  return R.scope.examVersion === "701" ? "SY0-701" : "SY0-801";
}

function pbqExamLabel(code) {
  return PBQ_EXAM_OPTIONS.find((opt) => opt.code === code)?.label || code;
}

function pbqExamControl(activeExam) {
  const scenarios = R.pbqPack?.scenarios || [];
  const options = PBQ_EXAM_OPTIONS.filter((opt) => (
    opt.code === "SY0-801" || opt.code === "SY0-701" || opt.code === "CS0-003" ||
    !R.pbqPack || scenarios.some((s) => s.exams?.includes(opt.code))
  ));
  const buttons = options.map((opt) => {
    const on = activeExam === opt.code;
    return `<button type="button" class="ready-lens ${on ? "on" : ""}" data-act="pbq-exam" data-lens="${opt.lens}" aria-pressed="${on ? "true" : "false"}">${opt.label}</button>`;
  }).join("");
  return `<div class="rev-fieldset"><div class="ready-lenses" role="group" aria-label="PBQ exam filter">${buttons}</div></div>`;
}

export function renderPbqHub() {
  if (!R.pbqPack && !R.pbqLoading) {
    R.pbqLoading = true;
    void finishPbqLoad();
  }
  const ver = activePbqExam();
  const verLabel = pbqExamLabel(ver);
  const examSwitch = pbqExamControl(ver);
  const isSecPlus = ver === "SY0-801" || ver === "SY0-701";
  const domainFilter = isSecPlus ? reviseApi.domainFilterHtml() : "";
  let body;
  if (!R.pbqPack) {
    body = `<section class="rev-card-block" aria-busy="true">
      <h2>Performance-based questions</h2>
      ${examSwitch}
      <p class="pbq-empty" role="status">Loading scenarios…</p>
    </section>`;
  } else if (!R.pbqPack.scenarios.length) {
    body = `<section class="rev-card-block">
      <h2>Performance-based questions</h2>
      ${examSwitch}
      ${domainFilter}
      <p class="pbq-empty" role="status">No PBQ scenarios are available yet.</p>
    </section>`;
  } else {
    const list = filteredPbqs();
    const progress = loadPbqProgress(safeStorage());
    const rows = list.map((scenario) => pbqPickRow(scenario, progress[scenario.id])).join("");
    const listHtml = rows
      ? `<div class="pbq-list">${rows}</div>`
      : `<p class="pbq-empty" role="status">No PBQs match this exam and domain filter.</p>`;
    body = `<section class="rev-card-block">
      <h2>Performance-based questions</h2>
      ${examSwitch}
      <p class="rev-fine">${list.length} scenario${list.length === 1 ? "" : "s"} for ${escapeHtml(verLabel)}. Scores stay on this device and travel with progress sync.</p>
      ${domainFilter}
      ${listHtml}
    </section>`;
  }
  return `<div class="rev-page">
    <div class="rev-top">
      <button type="button" class="rev-back" data-act="leave" aria-label="Back to the map">Back</button>
      <div class="rev-top-title">
        <h1>Revise</h1>
        <p class="rev-kicker">Order, match, triage, and configuration scenarios for the active exam or subject.</p>
      </div>
    </div>
    <div class="rev-body">
      ${reviseApi.revTabs()}
      <div id="rev-tab-panel" role="tabpanel" aria-labelledby="rev-tab-pbq">${body}</div>
    </div>
  </div>`;
}

export function pbqPickRow(scenario, rec) {
  const status = pbqStatusText(rec);
  const passed = Boolean(rec?.passed);
  return `<button type="button" class="pbq-pick ${passed ? "is-passed" : ""}" data-act="pbq-open" data-id="${escapeHtml(scenario.id)}">
    <span class="pbq-pick-title">${escapeHtml(scenario.title)}</span>
    <span class="pbq-badges">
      ${scenario.domain ? `<span class="pbq-badge">${escapeHtml(scenario.domain)}</span>` : ""}
      <span class="pbq-badge pbq-badge-type">${escapeHtml(PBQ_TYPE_LABEL[scenario.type] || scenario.type)}</span>
    </span>
    <span class="pbq-status">${escapeHtml(status)}</span>
  </button>`;
}

export function pbqStatusText(rec) {
  if (!rec || !(rec.attempts > 0)) return "Not tried";
  const score = formatPbqScore(rec.bestScore, rec.total);
  const tries = `${rec.attempts} attempt${rec.attempts === 1 ? "" : "s"}`;
  if (rec.passed) return `Passed · ${score} · ${tries}`;
  return `Best ${score} · ${tries}`;
}

export function filteredPbqs() {
  const ver = activePbqExam();
  const isSecPlus = ver === "SY0-801" || ver === "SY0-701";
  return (R.pbqPack?.scenarios || []).filter((scenario) => scenarioMatches(scenario, {
    examVersion: ver,
    domainIds: isSecPlus ? R.scope.domainIds : [],
  }));
}

export function currentPbq() {
  if (!R.pbqRun || !R.pbqPack) return null;
  return R.pbqPack.scenarios.find((scenario) => scenario.id === R.pbqRun.id) || null;
}

export function safeStorage() {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

export async function finishPbqLoad() {
  const epoch = R.pbqEpoch;
  let pack;
  try {
    pack = await loadPbqPack(reviseApi.appState()?.key);
  } catch {
    pack = { version: 1, scenarios: [], missing: true };
  }
  if (epoch !== R.pbqEpoch) return;
  R.pbqPack = pack;
  R.pbqLoading = false;
  if (reviseApi.isReviseVisible() && ((R.view === "hub" && (R.hubTab === "pbq" || R.hubTab === "readiness")) || R.view === "pbq")) reviseApi.render();
}

export function freshPbqRun(scenario) {
  return {
    id: scenario.id,
    order: scenario.type === "order" ? shuffledOrder(scenario.items, scenario.answer) : [],
    picks: {},
    selected: [],
    grade: null,
  };
}

export function openPbq(id) {
  const scenario = (R.pbqPack?.scenarios || []).find((item) => item.id === id);
  if (!scenario) return;
  R.pbqRun = freshPbqRun(scenario);
  R.view = "pbq";
  reviseApi.render();
  if (R.hooks.els.revise) R.hooks.els.revise.scrollTop = 0;
}

export function movePbqItem(id, dir) {
  if (!R.pbqRun || R.pbqRun.grade || !id) return;
  const order = R.pbqRun.order || [];
  const i = order.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= order.length) return;
  const next = order.slice();
  const swap = next[i];
  next[i] = next[j];
  next[j] = swap;
  R.pbqRun.order = next;
  reviseApi.render();
  const act = dir < 0 ? "pbq-up" : "pbq-down";
  const btn = R.hooks.els.revise?.querySelector(`[data-act="${act}"][data-id="${CSS.escape(id)}"]`);
  if (btn && !btn.disabled) btn.focus();
  else R.hooks.els.revise?.querySelector(`[data-act="${dir < 0 ? "pbq-down" : "pbq-up"}"][data-id="${CSS.escape(id)}"]`)?.focus();
}

export function responseForPbq(scenario, run) {
  if (scenario.type === "order") return run.order || [];
  if (scenario.type === "match" || scenario.type === "config") return run.picks || {};
  return run.selected || [];
}

export function checkPbq() {
  const scenario = currentPbq();
  if (!scenario || !R.pbqRun || R.pbqRun.grade) return;
  const grade = gradePbq(scenario, responseForPbq(scenario, R.pbqRun));
  R.pbqRun.grade = grade;
  try {
    recordPbqAttempt(safeStorage(), scenario.id, grade);
  } catch { /* private mode */ }
  R.hooks.onStudyDataChanged?.();
  reviseApi.render();
  R.hooks.els.revise?.querySelector(".pbq-score")?.focus?.();
}

export function retryPbq() {
  const scenario = currentPbq();
  if (!scenario) return;
  R.pbqRun = freshPbqRun(scenario);
  reviseApi.render();
  if (R.hooks.els.revise) R.hooks.els.revise.scrollTop = 0;
}

export function nextPbq() {
  const list = filteredPbqs();
  if (!list.length) {
    R.view = "hub";
    R.hubTab = "pbq";
    reviseApi.render();
    return;
  }
  const index = list.findIndex((scenario) => scenario.id === R.pbqRun?.id);
  const next = list[(index + 1) % list.length];
  if (!next || next.id === R.pbqRun?.id) {
    R.hooks.toast?.("This is the only PBQ in the current filter.");
    R.pbqRun = freshPbqRun(next || currentPbq());
    reviseApi.render();
    return;
  }
  openPbq(next.id);
}

export function renderPbq() {
  const scenario = currentPbq();
  if (!scenario || !R.pbqRun) return "";
  const graded = Boolean(R.pbqRun.grade);
  const score = graded ? formatPbqScore(R.pbqRun.grade.score, R.pbqRun.grade.total) : "";
  const controls = scenario.type === "order"
    ? renderPbqOrder(scenario)
    : scenario.type === "match"
      ? renderPbqMatch(scenario)
      : scenario.type === "config"
        ? renderPbqConfig(scenario)
        : renderPbqSelect(scenario);
  const svg = pbqSvgHtml(scenario.svg);
  const explanation = graded && scenario.explanation
    ? `<section class="pbq-explain"><h2>Explanation</h2>${reviseApi.faceHtml(scenario.explanation)}</section>`
    : "";
  const related = graded ? renderPbqRelated(scenario) : "";
  const actions = graded
    ? `<div class="rev-pbq-actions">
        <button type="button" class="tool" data-act="pbq-retry">Try again</button>
        <button type="button" class="solid" data-act="pbq-next">Next PBQ</button>
      </div>`
    : `<div class="rev-pbq-actions">
        <button type="button" class="solid" data-act="pbq-check">Check answer</button>
      </div>`;
  const scoreHtml = graded
    ? `<p class="pbq-score ${R.pbqRun.grade.exact ? "is-exact" : "is-partial"}" role="status" tabindex="-1">${escapeHtml(score)}</p>`
    : "";
  return `<div class="rev-page rev-study">
    <div class="rev-top">
      <button type="button" class="rev-back" data-act="pbq-back" aria-label="Back to PBQ list">Back</button>
      <div class="rev-top-title">
        <h1>${escapeHtml(scenario.title)}</h1>
        <p class="rev-kicker">${escapeHtml(pbqKicker(scenario))}</p>
      </div>
    </div>
    <div class="rev-body rev-study-body">
      <article class="rev-flash pbq-card">
        <div class="pbq-badges pbq-card-badges">
          ${scenario.domain ? `<span class="pbq-badge">${escapeHtml(scenario.domain)}</span>` : ""}
          <span class="pbq-badge pbq-badge-type">${escapeHtml(PBQ_TYPE_LABEL[scenario.type] || scenario.type)}</span>
        </div>
        ${scenario.prompt ? `<div class="rev-prose pbq-prompt">${reviseApi.faceHtml(scenario.prompt)}</div>` : ""}
        ${svg}
        ${selectHint(scenario)}
        ${controls}
        ${scoreHtml}
        ${explanation}
        ${related}
      </article>
      ${actions}
    </div>
  </div>`;
}

export function pbqKicker(scenario) {
  const ver = activePbqExam();
  const bits = [ver, PBQ_TYPE_LABEL[scenario.type] || scenario.type];
  if (scenario.domain) bits.splice(1, 0, `Domain ${scenario.domain}`);
  return bits.join(" · ");
}

export function selectHint(scenario) {
  if (scenario.type !== "triage" && scenario.type !== "select") return "";
  const n = scenario.answer?.length || 0;
  if (!n) return "";
  return `<p class="pbq-hint">Select ${n}</p>`;
}

export function pbqSvgHtml(svg) {
  const clean = sanitizeDiagramSvg(svg);
  if (!clean) return "";
  return frameDiagramFigure(clean, "pbq-diagram");
}

export function choiceLabel(list, id) {
  const found = (list || []).find((item) => item.id === id);
  return found?.label || id || "";
}

export function renderPbqOrder(scenario) {
  const grade = R.pbqRun.grade;
  const rows = (R.pbqRun.order || []).map((id, index) => {
    const row = grade?.items?.[index];
    const missed = Boolean(row && !row.correct);
    const cls = !grade ? "" : row?.correct ? "is-correct" : "is-missed";
    const expected = missed ? choiceLabel(scenario.items, row.expected) : "";
    const label = choiceLabel(scenario.items, id);
    const pos = index + 1;
    const upOff = index === 0 || grade;
    const downOff = index === (R.pbqRun.order.length - 1) || grade;
    return `<li class="pbq-item ${cls}">
      <span class="pbq-pos" aria-hidden="true">${pos}</span>
      <span class="pbq-label">${inline(label)}</span>
      ${grade ? `<span class="pbq-mark">${row?.correct ? "Correct" : "Missed"}</span>` : ""}
      <span class="pbq-moves">
        <button type="button" data-act="pbq-up" data-id="${escapeHtml(id)}" aria-label="Move ${escapeHtml(label)} up from position ${pos}" ${upOff ? "disabled" : ""}>Move up</button>
        <button type="button" data-act="pbq-down" data-id="${escapeHtml(id)}" aria-label="Move ${escapeHtml(label)} down from position ${pos}" ${downOff ? "disabled" : ""}>Move down</button>
      </span>
      ${missed ? `<p class="pbq-expected">Right answer: ${inline(expected)}</p>` : ""}
    </li>`;
  }).join("");
  return `<ol class="pbq-order" aria-label="Reorder these items">${rows}</ol>`;
}

export function renderPbqMatch(scenario) {
  const grade = R.pbqRun.grade;
  const rows = (scenario.items || []).map((item) => {
    const row = grade?.items?.find((entry) => entry.id === item.id);
    const missed = Boolean(row && !row.correct);
    const cls = !grade ? "" : row?.correct ? "is-correct" : "is-missed";
    const expected = missed ? choiceLabel(scenario.options, row.expected) : "";
    return `<div class="pbq-row ${cls}">
      <label class="pbq-row-label" for="pbq-pick-${escapeHtml(item.id)}">${inline(item.label)}</label>
      ${pbqSelect(`pbq-pick-${item.id}`, item.id, scenario.options, R.pbqRun.picks?.[item.id] || "", gradedDisabled())}
      ${grade ? `<span class="pbq-mark">${row?.correct ? "Correct" : "Missed"}</span>` : ""}
      ${missed ? `<p class="pbq-expected">Right answer: ${inline(expected)}</p>` : ""}
    </div>`;
  }).join("");
  return `<div class="pbq-match">${rows}</div>`;
}

export function renderPbqConfig(scenario) {
  const grade = R.pbqRun.grade;
  const rows = (scenario.items || []).map((item) => {
    const row = grade?.items?.find((entry) => entry.id === item.id);
    const missed = Boolean(row && !row.correct);
    const cls = !grade ? "" : row?.correct ? "is-correct" : "is-missed";
    const expected = missed ? choiceLabel(item.options, row.expected) : "";
    return `<div class="pbq-row ${cls}">
      <label class="pbq-row-label" for="pbq-pick-${escapeHtml(item.id)}">${inline(item.label)}</label>
      ${pbqSelect(`pbq-pick-${item.id}`, item.id, item.options, R.pbqRun.picks?.[item.id] || "", gradedDisabled())}
      ${grade ? `<span class="pbq-mark">${row?.correct ? "Correct" : "Missed"}</span>` : ""}
      ${missed ? `<p class="pbq-expected">Right answer: ${inline(expected)}</p>` : ""}
    </div>`;
  }).join("");
  return `<div class="pbq-config">${rows}</div>`;
}

export function renderPbqSelect(scenario) {
  const grade = R.pbqRun.grade;
  const selected = new Set(R.pbqRun.selected || []);
  const rows = (scenario.options || []).map((opt) => {
    const row = grade?.items?.find((entry) => entry.id === opt.id);
    let cls = "";
    let mark = "";
    let expected = "";
    if (row?.hit) {
      cls = "is-correct";
      mark = "Correct";
    } else if (row?.missed) {
      cls = "is-missed";
      mark = "Missed";
      expected = "Right answer";
    } else if (row?.extra) {
      cls = "is-extra";
      mark = "Not part of the answer";
    }
    const on = selected.has(opt.id);
    return `<label class="pbq-option ${cls}">
      <input type="checkbox" data-act="pbq-toggle" value="${escapeHtml(opt.id)}" ${on ? "checked" : ""} ${grade ? "disabled" : ""}>
      <span class="pbq-label">${inline(opt.label)}</span>
      ${mark ? `<span class="pbq-mark">${escapeHtml(mark)}</span>` : ""}
      ${expected ? `<span class="pbq-expected">${escapeHtml(expected)}</span>` : ""}
    </label>`;
  }).join("");
  return `<div class="pbq-select-list" role="group" aria-label="Select the answers">${rows}</div>`;
}

export function gradedDisabled() {
  return R.pbqRun?.grade ? "disabled" : "";
}

export function pbqSelect(fieldId, itemId, options, value, disabled) {
  const opts = [`<option value="">Choose…</option>`].concat((options || []).map((opt) => {
    const on = opt.id === value ? "selected" : "";
    return `<option value="${escapeHtml(opt.id)}" ${on}>${escapeHtml(opt.label)}</option>`;
  }));
  return `<select class="pbq-select" id="${escapeHtml(fieldId)}" data-act="pbq-pick" data-item="${escapeHtml(itemId)}" ${disabled}>${opts.join("")}</select>`;
}

export function renderPbqRelated(scenario) {
  const ids = scenario.relatedNodeIds || [];
  if (!ids.length) return "";
  const index = reviseApi.appState()?.index;
  const chips = ids.map((id) => {
    const title = index?.byId?.get(id)?.title || id;
    if (!index?.byId?.has(id)) {
      return `<span class="pbq-chip is-missing">${escapeHtml(title)}</span>`;
    }
    return `<button type="button" class="pbq-chip" data-act="open-topic" data-id="${escapeHtml(id)}">${escapeHtml(title)}</button>`;
  }).join("");
  return `<section class="pbq-related"><h2>Related topics</h2><div class="pbq-chips">${chips}</div></section>`;
}
