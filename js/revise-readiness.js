import { escapeHtml } from "./notes.js";
import { collectCards } from "./cards.js";
import { loadStore } from "./schedule.js";
import { loadMockHistory } from "./progress.js";
import { formatPbqScore, loadPbqPack, loadPbqProgress } from "./pbq.js";
import { loadLenses } from "./lenses.js";
import { DRILL_LIMIT, DRILL_MS, lensExamVersion, prioritizeDrillCards, weakestObjectives, scoreLens, selectLens, statusForNode, tierLabel } from "./readiness.js";
import { R, reviseApi, CARD_MODES, NODE_STATUS_LABEL } from "./revise-state.js";

export function readyPct(n) {
  if (n == null || !Number.isFinite(Number(n))) return "—";
  return `${Math.round(Number(n))}%`;
}

export function formatWeight(n) {
  const v = Number(n) || 0;
  return Number.isInteger(v) ? `${v}%` : `${v}%`;
}

export function nodeStatusLabel(status) {
  return NODE_STATUS_LABEL[status] || NODE_STATUS_LABEL.unseen;
}

export function lensNodeIds(lens) {
  const ids = [];
  for (const domain of lens?.domains || []) {
    for (const objective of domain.objectives || []) ids.push(...(objective.nodeIds || []));
  }
  return ids;
}

export function cardsForNodeIds(nodeIds) {
  const want = new Set(nodeIds || []);
  if (!want.size) return [];
  const st = reviseApi.appState();
  if (!st?.index) return [];
  const out = [];
  const seen = new Set();
  for (const mode of CARD_MODES) {
    const { cards } = collectCards(st.index, st.subjects, { branchIds: [], sectionIds: [], domainIds: [], mode });
    for (const card of cards) {
      if (!want.has(card.nodeId) || !card.id || seen.has(card.id)) continue;
      seen.add(card.id);
      out.push(card);
    }
  }
  return out;
}

export function chosenLens(pack) {
  const list = pack?.lenses || [];
  if (R.lensChoice) {
    const picked = list.find((lens) => lens.id === R.lensChoice);
    if (picked) return picked;
  }
  return selectLens(list, R.scope.examVersion);
}

export function currentReadiness() {
  const lens = chosenLens(R.lensPack);
  if (!lens) return null;
  R.store = R.store || loadStore();
  const cards = cardsForNodeIds(lensNodeIds(lens));
  const report = scoreLens(lens, {
    cards,
    records: R.store.cards || {},
    mockHistory: loadMockHistory(reviseApi.safeStorage()),
    pbqProgress: loadPbqProgress(reviseApi.safeStorage()),
  });
  return { lens, cards, report };
}

export function readinessShell(body, kicker) {
  return `<div class="rev-page">
    <div class="rev-top">
      <button type="button" class="rev-back" data-act="leave" aria-label="Back to the map">Back</button>
      <div class="rev-top-title">
        <h1>Revise</h1>
        <p class="rev-kicker">${escapeHtml(kicker)}</p>
      </div>
    </div>
    <div class="rev-body">
      ${reviseApi.revTabs()}
      <div id="rev-tab-panel" role="tabpanel" aria-labelledby="rev-tab-readiness">${body}</div>
    </div>
  </div>`;
}

export function renderReadinessHub() {
  if (!R.lensPack && !R.lensLoading) {
    R.lensLoading = true;
    void finishLensLoad();
  }
  if (!R.pbqPack && !R.pbqLoading) {
    R.pbqLoading = true;
    void reviseApi.finishPbqLoad();
  }
  const kicker = "Exam readiness from the cards, mocks, and PBQs already on this device.";
  if (!R.lensPack) {
    return readinessShell(`<section class="rev-card-block" aria-busy="true">
      <h2>Readiness</h2>
      <p class="pbq-empty" role="status">Loading exam lenses…</p>
    </section>`, kicker);
  }
  if (!R.lensPack.lenses.length) {
    return readinessShell(`<section class="rev-card-block">
      <h2>Readiness</h2>
      <p class="pbq-empty" role="status">No exam lens is available yet. Flashcards, mock exams, and PBQs are unchanged.</p>
    </section>`, kicker);
  }
  const lens = chosenLens(R.lensPack);
  const switcher = lensSwitcher(R.lensPack, lens);
  if (!lens) {
    return readinessShell(`<section class="rev-card-block">
      <h2>Readiness</h2>
      ${switcher}
      <p class="pbq-empty" role="status">No lens is linked to this exam yet. Choose one above, or switch the exam version.</p>
    </section>`, kicker);
  }
  const model = currentReadiness();
  return readinessShell(`<section class="rev-card-block">
    <h2>Readiness</h2>
    ${switcher}
    ${renderReadinessReport(model)}
  </section>`, kicker);
}

export function lensSwitcher(pack, lens) {
  const buttons = (pack?.lenses || []).map((item) => {
    const on = Boolean(lens && item.id === lens.id);
    return `<button type="button" class="ready-lens ${on ? "on" : ""}" data-act="ready-lens" data-id="${escapeHtml(item.id)}" aria-pressed="${on ? "true" : "false"}">${escapeHtml(item.title)}</button>`;
  }).join("");
  const secVer = lensExamVersion(lens);
  const verLegend = secVer === "801" || secVer === "701"
    ? `<div class="rev-legend">Security+ exam <span class="rev-ver-switch" role="radiogroup" aria-label="Security+ exam version">${reviseApi.examVersionControl()}</span></div>`
    : `<div class="rev-legend">Exam lenses</div>`;
  return `<div class="rev-fieldset">
    ${verLegend}
    <div class="ready-lenses" role="group" aria-label="Exam lenses">${buttons}</div>
  </div>`;
}

export function renderReadinessReport(model) {
  if (!model?.report) return `<p class="pbq-empty" role="status">This lens has nothing to score yet.</p>`;
  const { report, cards } = model;
  if (!report.domains.length) return `<p class="pbq-empty" role="status">This lens has no domains yet.</p>`;
  const objectives = report.domains.flatMap((domain) => domain.objectives);
  const drillCount = prioritizeDrillCards({
    objectives,
    cards,
    records: R.store?.cards || {},
    limit: DRILL_LIMIT,
  }).length;
  const overall = readyPct(report.overall.readiness);
  return `<div class="ready-strip">
      <div class="ready-score">
        <span class="ready-score-num">${overall}</span>
        <span class="ready-k">Exam-weighted readiness</span>
      </div>
      <p class="ready-count"><strong>${report.readyCount}</strong> of ${report.objectiveCount} objective${report.objectiveCount === 1 ? "" : "s"} ready</p>
      ${weakestCallout(report)}
      <button type="button" class="solid ready-drill" data-act="ready-drill" ${drillCount ? "" : "disabled"}>5-min weak-spot drill</button>
    </div>
    ${renderWeakestObjectives(report)}
    <ul class="ready-legend">
      <li><span class="ready-swatch tier-unstarted"></span>Unstarted</li>
      <li><span class="ready-swatch tier-needs-work"></span>Needs work</li>
      <li><span class="ready-swatch tier-building"></span>Building</li>
      <li><span class="ready-swatch tier-ready"></span>Ready</li>
    </ul>
    <div class="ready-domains">
      ${report.domains.map((domain) => renderDomainCard(domain, cards)).join("")}
    </div>
    <p class="rev-fine">Objective tiles use spaced-repetition cards and PBQ scores. Domain bars blend in mock accuracy for this exam when you have attempts. Unstarted means nothing in that objective has been rated yet.</p>`;
}

export function renderWeakestObjectives(report) {
  const weak = weakestObjectives(report, 5);
  const mockBit = (o) => (o.mockTotal ? `missed ${o.mockTotal - o.mockCorrect} of ${o.mockTotal} in mocks` : "");
  if (!weak.length) return "";
  const rows = weak.map((o) => {
    const bits = [mockBit(o), `${o.lapsed} lapsed`, `${o.due} due`, `${o.unseen} unseen`].filter((b) => b && !b.startsWith("0 "));
    return `<li><button type="button" class="ready-weak-row tier-${o.tier}" data-act="ready-obj" data-id="${escapeHtml(o.id)}"><span class="ready-tile-id">${escapeHtml(o.id)}</span> <span class="ready-weak-title">${escapeHtml(o.title)}</span> <strong>${o.readiness == null ? "—" : readyPct(o.readiness)}</strong>${bits.length ? ` <span class="rev-fine">${escapeHtml(bits.join(" · "))}</span>` : ""}</button></li>`;
  }).join("");
  return `<section class="ready-weaklist" aria-label="Weakest objectives">
    <h3 class="rev-sub">Weakest objectives</h3>
    <ol>${rows}</ol>
    <button type="button" class="solid" data-act="ready-drill-weak" data-ids="${escapeHtml(weak.map((o) => o.id).join(","))}">Review these</button>
  </section>`;
}

export function weakestCallout(report) {
  const weak = report.weakest;
  if (!weak) return "";
  return `<div class="ready-weak">
    <span class="ready-k">Weakest domain</span>
    <strong>${escapeHtml(weak.id)} ${escapeHtml(weak.title)}</strong>
    <span>${escapeHtml(formatWeight(weak.weight))} · ${readyPct(weak.readiness)} · ${escapeHtml(tierLabel(weak.tier))}</span>
  </div>`;
}

export function tileMeta(objective) {
  const bits = [];
  if (objective.due) bits.push(`${objective.due} due`);
  if (objective.pbqCount) {
    bits.push(objective.pbqScored ? `${objective.pbqScored}/${objective.pbqCount} PBQ` : `${objective.pbqCount} PBQ`);
  }
  return bits.join(" · ");
}

export function renderDomainCard(domain, cards) {
  const width = domain.readiness == null ? 0 : Math.max(0, Math.min(100, Math.round(domain.readiness)));
  const mockNote = domain.mockPct == null ? "" : `<span class="ready-mock">Mock ${domain.mockPct}%</span>`;
  const tiles = domain.objectives.map((objective) => renderObjectiveTile(objective)).join("");
  const detail = domain.objectives.find((objective) => objective.id === R.readyFocus);
  return `<section class="ready-domain tier-${domain.tier}">
    <div class="ready-domain-head">
      <h3>${escapeHtml(domain.id)} ${escapeHtml(domain.title)}</h3>
      <p class="ready-domain-meta">
        <span>${escapeHtml(formatWeight(domain.weight))} of the exam</span>
        <span>${readyPct(domain.readiness)} · ${escapeHtml(tierLabel(domain.tier))}</span>
        ${mockNote}
      </p>
    </div>
    <div class="ready-bar" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${width}" aria-valuetext="${escapeHtml(tierLabel(domain.tier))}" aria-label="${escapeHtml(domain.title)} readiness">
      <span style="width:${width}%"></span>
    </div>
    ${tiles ? `<div class="ready-tiles">${tiles}</div>` : `<p class="rev-fine">No objectives in this domain yet.</p>`}
    ${detail ? renderObjectiveDetail(detail, cards) : ""}
  </section>`;
}

export function renderObjectiveTile(objective) {
  const on = R.readyFocus === objective.id;
  const meta = tileMeta(objective);
  const line = meta ? `${tierLabel(objective.tier)} · ${meta}` : tierLabel(objective.tier);
  const label = `${objective.id} ${objective.title}, ${readyPct(objective.readiness)}, ${line}`;
  return `<button type="button" class="ready-tile tier-${objective.tier}" data-act="ready-obj" data-id="${escapeHtml(objective.id)}" aria-pressed="${on ? "true" : "false"}" aria-label="${escapeHtml(label)}">
    <span class="ready-tile-id">${escapeHtml(objective.id)}</span>
    <span class="ready-tile-title">${escapeHtml(objective.title)}</span>
    <span class="ready-tile-pct">${readyPct(objective.readiness)}</span>
    <span class="ready-tile-meta">${escapeHtml(line)}</span>
  </button>`;
}

export function renderObjectiveDetail(objective, cards) {
  const meta = `${readyPct(objective.readiness)} · ${tierLabel(objective.tier)} · ${objective.due} due · ${objective.unseen} unseen`;
  return `<div class="ready-detail" tabindex="-1">
    <h4>${escapeHtml(objective.id)} ${escapeHtml(objective.title)}</h4>
    <p class="rev-fine">${escapeHtml(meta)}</p>
    <h4 class="rev-sub">Topics</h4>
    <div class="ready-chips">${renderNodeChips(objective, cards)}</div>
    ${renderPbqChips(objective)}
    <div class="ready-actions">
      <button type="button" class="solid ready-drill" data-act="ready-drill-obj" data-id="${escapeHtml(objective.id)}">Drill this objective</button>
    </div>
  </div>`;
}

export function renderNodeChips(objective, cards) {
  if (!objective.nodeIds.length) return `<p class="rev-fine">No topics are mapped to this objective.</p>`;
  const now = Date.now();
  const index = reviseApi.appState()?.index;
  return objective.nodeIds.map((id) => {
    const node = index?.byId?.get(id);
    const title = node?.title || id;
    if (!index?.byId?.has(id)) return `<span class="ready-chip is-missing">${escapeHtml(title)}</span>`;
    const recs = cards.filter((card) => card.nodeId === id).map((card) => R.store.cards?.[card.id] || null);
    const status = statusForNode(recs.length ? recs : [null], now);
    const kind = NODE_STATUS_LABEL[status.status] ? status.status : "unseen";
    return `<button type="button" class="ready-chip status-${kind}" data-act="open-topic" data-id="${escapeHtml(id)}">
      <span class="ready-chip-title">${escapeHtml(title)}</span>
      <span class="ready-chip-status">${escapeHtml(nodeStatusLabel(kind))}</span>
    </button>`;
  }).join("");
}

export function renderPbqChips(objective) {
  if (!objective.pbqIds.length) return "";
  const progress = loadPbqProgress(reviseApi.safeStorage());
  const chips = objective.pbqIds.map((id) => {
    const scenario = (R.pbqPack?.scenarios || []).find((item) => item.id === id);
    const title = scenario?.title || id;
    const rec = progress[id];
    const extra = rec?.attempts ? formatPbqScore(rec.bestScore, rec.total) : "Not tried";
    return `<button type="button" class="ready-chip" data-act="ready-pbq" data-id="${escapeHtml(id)}">
      <span class="ready-chip-title">${escapeHtml(title)}</span>
      <span class="ready-chip-status">${escapeHtml(extra)}</span>
    </button>`;
  }).join("");
  return `<h4 class="rev-sub">Performance-based questions</h4><div class="ready-chips">${chips}</div>`;
}

export async function finishLensLoad() {
  const epoch = R.lensEpoch;
  let pack;
  try {
    pack = await loadLenses(reviseApi.appState()?.key);
  } catch {
    pack = { version: 1, lenses: [], missing: true };
  }
  if (epoch !== R.lensEpoch) return;
  R.lensPack = pack;
  R.lensLoading = false;
  if (reviseApi.isReviseVisible() && R.view === "hub" && R.hubTab === "readiness") reviseApi.render();
}

export async function openPbqFromReadiness(id) {
  const epoch = R.pbqEpoch;
  try {
    if (!R.pbqPack) R.pbqPack = await loadPbqPack(reviseApi.appState()?.key);
  } catch {
    R.pbqPack = { version: 1, scenarios: [], missing: true };
  }
  R.pbqLoading = false;
  if (epoch !== R.pbqEpoch || !reviseApi.isReviseVisible()) return;
  const scenario = (R.pbqPack?.scenarios || []).find((item) => item.id === id);
  if (!scenario) {
    R.hooks.toast?.("That PBQ is not available.");
    return;
  }
  R.hubTab = "pbq";
  reviseApi.openPbq(id);
}

export function beginDrill(picked, extra) {
  reviseApi.stopMockTimer();
  reviseApi.stopDrillTimer();
  R.mock = null;
  R.queue = picked;
  R.cursor = 0;
  R.revealed = false;
  R.session = { done: [], startedAt: Date.now(), ...extra };
  R.view = "study";
  reviseApi.markCurrentIntroduced();
  reviseApi.render();
  if (R.hooks.els.revise) R.hooks.els.revise.scrollTop = 0;
}

export function startWeakSpotDrill(onlyIds = null) {
  const model = currentReadiness();
  if (!model) {
    R.hooks.toast?.("No exam lens is available yet.");
    return;
  }
  R.store = loadStore();
  const picked = prioritizeDrillCards({
    objectives: model.report.domains.flatMap((domain) => domain.objectives)
      .filter((o) => !onlyIds || onlyIds.includes(o.id)),
    cards: model.cards,
    records: R.store.cards || {},
    limit: DRILL_LIMIT,
    includeMature: Boolean(onlyIds),
  });
  if (!picked.length) {
    R.hooks.toast?.("Nothing weak is waiting in this lens.");
    return;
  }
  beginDrill(picked, {
    kind: "weak-spot",
    endsAt: Date.now() + DRILL_MS,
    timeUp: false,
    planned: picked.length,
    returnTab: "readiness",
  });
}

export function startObjectiveDrill(id) {
  const model = currentReadiness();
  const objective = model?.report.domains.flatMap((domain) => domain.objectives).find((item) => item.id === id);
  if (!objective) return;
  R.store = loadStore();
  const mine = model.cards.filter((card) => objective.nodeIds.includes(card.nodeId));
  if (!mine.length) {
    R.hooks.toast?.("No cards for this objective yet.");
    return;
  }
  const picked = prioritizeDrillCards({
    objectives: [objective],
    cards: mine,
    records: R.store.cards || {},
    limit: mine.length,
    includeMature: true,
  });
  if (!picked.length) {
    R.hooks.toast?.("No cards for this objective yet.");
    return;
  }
  beginDrill(picked, {
    kind: "objective",
    objectiveTitle: `${objective.id} ${objective.title}`,
    planned: picked.length,
    returnTab: "readiness",
  });
}
