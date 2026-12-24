// Home overview grid, continue-studying strip, recents, and bookmarks.

import { collectCards, collectTermsForNode, keyPointsOf, parsePracticePairs } from "./cards.js";
import { openGlossary, openRevise } from "./glossary-view.js";
import { escapeHtml } from "./notes.js";
import { loadPbqProgress } from "./pbq.js";
import { noteProgressTouched } from "./progress-io.js";
import { BOOKMARKS_KEY, loadMockHistory, pushRecent, RECENT_KEY } from "./progress.js";
import { scoreLens, tierLabel } from "./readiness.js";
import { currentExamVersion, getReviseStore } from "./revise.js";
import { subjectOfNode } from "./route.js";
import { refreshSearchIfActive } from "./search-ui.js";
import { app, cardScopeCache, els, state, ui } from "./state.js";
import { lensNodeSet, subjectMastery } from "./study-metrics.js";

const CARD_MODES = ["keypoints", "practice", "terms"];

export function readStoredIds(key) {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "[]");
    if (!Array.isArray(raw)) return [];
    const out = [];
    const seen = new Set();
    for (const item of raw) {
      const id = typeof item === "string" ? item : item?.id;
      if (typeof id !== "string" || !id || id.length > 120 || seen.has(id)) continue;
      seen.add(id);
      out.push(id);
    }
    return out;
  } catch {
    return [];
  }
}

export function writeStoredIds(key, ids) {
  try { localStorage.setItem(key, JSON.stringify(ids)); } catch { /* ignore */ }
}

export function liveStoredIds(key, limit) {
  const ids = readStoredIds(key).filter((id) => state.index?.byId.has(id) && id !== state.index.rootId);
  return limit ? ids.slice(0, limit) : ids;
}

export function rememberRecent(id) {
  if (!id || !state.index?.byId.has(id) || id === state.index.rootId) return;
  try { pushRecent(localStorage, id); } catch { /* ignore */ }
  noteProgressTouched();
}

export function noteOpenedTopic(id) {
  if (!id || ui.recentNoted === id) return;
  ui.recentNoted = id;
  rememberRecent(id);
}

export function isBookmarked(id) {
  return readStoredIds(BOOKMARKS_KEY).includes(id);
}

export function toggleBookmark(id) {
  if (!id || !state.index?.byId.has(id) || id === state.index.rootId) return;
  const cur = readStoredIds(BOOKMARKS_KEY);
  const next = cur.includes(id) ? cur.filter((x) => x !== id) : [id, ...cur].slice(0, 200);
  writeStoredIds(BOOKMARKS_KEY, next);
  noteProgressTouched();
  app.renderPanel();
  refreshSearchIfActive();
  if (els.overviewGrid) els.overviewGrid.dataset.key = "";
  if (state.mode === "overview") renderOverview();
}

export function nodeHasRevisionCards(node) {
  if (!node) return false;
  if (keyPointsOf(node).length) return true;
  if (collectTermsForNode(node).length) return true;
  return parsePracticePairs(node.expanded || "").items.length > 0;
}

export function topicHasRevisionCards(id) {
  if (!id || !state.index) return false;
  if (cardScopeCache.has(id)) return cardScopeCache.get(id);
  if (!subjectOfNode(state.index, state.subjects, id)) {
    cardScopeCache.set(id, false);
    return false;
  }
  const seen = new Set();
  const walk = (cur) => {
    if (!cur || seen.has(cur)) return false;
    seen.add(cur);
    if (nodeHasRevisionCards(state.index.byId.get(cur))) return true;
    for (const kid of state.index.children.get(cur) || []) {
      if (walk(kid)) return true;
    }
    return false;
  };
  const has = walk(id);
  cardScopeCache.set(id, has);
  return has;
}

export function continuePill(id, starred) {
  const node = state.index.byId.get(id);
  const color = app.branchColor(id);
  const star = starred ? `<span class="ov-pill-star" aria-hidden="true">★</span>` : "";
  return `<button type="button" class="ov-pill" data-ov-node="${escapeHtml(id)}">
    <span class="dot" style="--c:${color}" aria-hidden="true"></span>
    <span class="ov-pill-title">${escapeHtml(node?.title || id)}</span>
    ${star}
  </button>`;
}

export function continueStripHtml(skipRecentId = "") {
  const bookIds = liveStoredIds(BOOKMARKS_KEY);
  const bookSet = new Set(bookIds);
  const recentIds = liveStoredIds(RECENT_KEY, 6).filter((id) => !bookSet.has(id) && id !== skipRecentId);
  if (!bookIds.length && !recentIds.length) return "";
  const pills = [
    ...bookIds.map((id) => continuePill(id, true)),
    ...recentIds.map((id) => continuePill(id, false)),
  ].join("");
  const heading = bookIds.length ? "Bookmarks & Recent" : "Recently viewed";
  return `<section class="ov-continue" aria-label="${heading}">
    <div class="ov-continue-label">${heading}</div>
    <div class="ov-pills">${pills}</div>
  </section>`;
}

export function sy0801ReadinessSummary(records) {
  if (!state.lensPack || !state.index) return null;
  const { lens, code, nodeIds } = lensNodeSet(state.lensPack, state.activeLensId, currentExamVersion());
  if (!lens || !nodeIds.size) return null;
  const cards = [];
  const seen = new Set();
  for (const mode of CARD_MODES) {
    const { cards: list } = collectCards(state.index, state.subjects, {
      branchIds: [],
      sectionIds: [],
      domainIds: [],
      mode,
    });
    for (const card of list) {
      if (!nodeIds.has(card.nodeId) || !card.id || seen.has(card.id)) continue;
      seen.add(card.id);
      cards.push(card);
    }
  }
  let mockHistory = [];
  let pbqProgress = {};
  try { mockHistory = loadMockHistory(localStorage); } catch { mockHistory = []; }
  try { pbqProgress = loadPbqProgress(localStorage); } catch { pbqProgress = {}; }
  const report = scoreLens(lens, {
    cards,
    records: records || {},
    mockHistory,
    pbqProgress,
  });
  return {
    lensId: lens.id,
    code,
    pct: report.overall.readiness == null ? 0 : Math.round(report.overall.readiness),
    started: report.overall.readiness != null,
    readyCount: report.readyCount,
    objectiveCount: report.objectiveCount,
    tier: report.overall.tier,
  };
}

export function studyStatusStripHtml(records) {
  const recentId = liveStoredIds(RECENT_KEY, 1)[0] || "";
  const recentNode = recentId ? state.index.byId.get(recentId) : null;
  const recentSub = recentId ? subjectOfNode(state.index, state.subjects, recentId) : null;
  const continueTile = recentNode
    ? `<button type="button" class="hub-tile hub-continue" data-ov-node="${escapeHtml(recentId)}">
        <span class="hub-kicker">Continue</span>
        <span class="hub-value hub-value-title">${escapeHtml(recentNode.title || recentId)}</span>
        <span class="hub-meta">${escapeHtml(recentSub?.title || "Resume topic")} →</span>
      </button>`
    : "";

  const dueN = state.dueCount || 0;
  const dueTile = `<button type="button" class="hub-tile ${dueN > 0 ? "hub-due-active" : "hub-due-clear"}" data-ov-act="due-smart">
    <span class="hub-kicker">Due today</span>
    <span class="hub-value hub-num">${dueN}</span>
    <span class="hub-meta">${dueN > 0 ? "Review due cards →" : "All caught up"}</span>
  </button>`;

  const ready = sy0801ReadinessSummary(records);
  const readyCode = ready?.code || "SY0-801";
  const readyPct = ready ? `${ready.pct}%` : "—";
  const readyMeta = ready
    ? (ready.started
      ? `${ready.readyCount}/${ready.objectiveCount} ready · ${tierLabel(ready.tier)}`
      : `${ready.objectiveCount} objectives · Not started`)
    : "Loading lens…";
  const readyTile = `<button type="button" class="hub-tile hub-ready tier-${ready?.tier || "unstarted"}" data-ov-act="readiness-801" data-lens-id="${escapeHtml(ready?.lensId || "")}">
    <span class="hub-kicker">${escapeHtml(readyCode)} Readiness</span>
    <span class="hub-value hub-num">${escapeHtml(readyPct)}</span>
    <span class="hub-meta">${escapeHtml(readyMeta)}</span>
  </button>`;

  return `<section class="study-hub-strip" aria-label="Study status">${continueTile}${dueTile}${readyTile}</section>`;
}

export function mockStatusHtml() {
  let history = [];
  try { history = loadMockHistory(localStorage); } catch { return ""; }
  const latest = history[0];
  if (!latest) return "";
  const code = latest.examVersion === "701" ? "SY0-701" : "SY0-801";
  const mark = latest.passed ? "Pass" : "Below pass";
  return `<p class="ov-mock-status"><span>Latest mock</span> ${escapeHtml(code)} · ${latest.correct}/${latest.total} (${latest.pct}%) · ${escapeHtml(mark)}</p>`;
}

export function renderOverview() {
  const grid = els.overviewGrid;
  if (!grid || !state.index) return;
  const root = state.index.byId.get(state.index.rootId);
  const title = root?.title || "Knowledge Compendium";
  const subjects = state.subjects;
  const topics = state.index.byId.size;
  let reviseRecords = {};
  try { reviseRecords = getReviseStore()?.cards || {}; } catch { reviseRecords = {}; }
  const recentId = liveStoredIds(RECENT_KEY, 1)[0] || "";
  const cards = subjects.map((subject) => {
    const node = state.index.byId.get(subject.rootId);
    const color = app.branchColor(subject.rootId);
    const summary = String(node?.summary || "").replace(/\s+/g, " ").trim();
    const kids = (state.index.children.get(subject.rootId) || []).filter((id) => app.passes(id));
    const preview = kids.slice(0, 4);
    const extra = kids.length - preview.length;
    const chips = preview.map((id) => {
      const child = state.index.byId.get(id);
      return `<button type="button" class="ov-chip" data-ov-node="${escapeHtml(id)}">${escapeHtml(child?.title || id)}</button>`;
    }).join("");
    const more = extra > 0 ? `<span class="ov-more">+${extra} more</span>` : "";
    const chipsHtml = chips || more ? `<div class="ov-chips">${chips}${more}</div>` : "";
    const summaryHtml = summary ? `<span class="ov-summary">${escapeHtml(summary)}</span>` : "";
    const mastery = subjectMastery(state.index, subject.rootId, reviseRecords);
    const progressTitle = mastery.total
      ? `${mastery.pct}% progress · ${mastery.mature} of ${mastery.total} cards mastered`
      : "No flashcards in this subject yet";
    const progressHtml = mastery.total
      ? `<div class="ov-progress" title="${escapeHtml(progressTitle)}">
          <div class="ov-progress-track" role="progressbar" aria-label="${escapeHtml(subject.title)} mastery" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${mastery.pct}">
            <span class="ov-progress-fill" style="width:${mastery.pct}%"></span>
          </div>
          <span class="ov-progress-pct">${mastery.pct}%</span>
        </div>`
      : "";
    return `<article class="ov-card" style="--c:${color}" data-ov-open="${escapeHtml(subject.slug)}">
      <div class="ov-card-top">
        <button type="button" class="ov-main" data-ov-open="${escapeHtml(subject.slug)}">
          <span class="ov-title"><span class="dot" style="--c:${color}" aria-hidden="true"></span><span class="ov-title-text">${escapeHtml(subject.title)}</span></span>
          <span class="ov-count">${escapeHtml(app.topicCountLabel(subject.count))}</span>
          ${summaryHtml}
        </button>
        <button type="button" class="ov-revise" data-ov-revise="${escapeHtml(subject.rootId)}">Revise</button>
      </div>
      ${progressHtml}
      ${chipsHtml}
    </article>`;
  }).join("");
  const html = `<div class="ov-wrap">
    <div class="ov-head">
      <div class="ov-head-text">
        <h1>${escapeHtml(title)}</h1>
        <p class="ov-count-line">${subjects.length} ${subjects.length === 1 ? "subject" : "subjects"} · ${topics} ${topics === 1 ? "topic" : "topics"}</p>
      </div>
      <div class="ov-actions">
        <button type="button" class="tool" data-ov-act="revise">Revise</button>
        <button type="button" class="tool" data-ov-act="glossary">Glossary</button>
      </div>
    </div>
    ${studyStatusStripHtml(reviseRecords)}
    ${continueStripHtml(recentId)}
    ${mockStatusHtml()}
    <div class="ov-cards">${cards}</div>
  </div>`;
  if (grid.dataset.key === html) return;
  const top = grid.scrollTop;
  grid.innerHTML = html;
  grid.dataset.key = html;
  grid.scrollTop = top;
}

export function onOverviewClick(e) {
  const grid = els.overviewGrid;
  if (!grid || !grid.contains(e.target)) return;
  const revise = e.target.closest("[data-ov-revise]");
  if (revise && grid.contains(revise)) {
    openRevise({ push: true, branchId: revise.dataset.ovRevise });
    return;
  }
  const act = e.target.closest("[data-ov-act]");
  if (act && grid.contains(act)) {
    const kind = act.dataset.ovAct;
    if (kind === "revise") openRevise({ push: true });
    else if (kind === "due") openRevise({ push: true, dueOnly: true });
    else if (kind === "due-smart") openRevise({ push: true, dueOnly: (state.dueCount || 0) > 0 });
    else if (kind === "readiness-801") openRevise({ push: true, tab: "readiness", lensId: act.dataset.lensId || null });
    else openGlossary({ push: true });
    return;
  }
  const chip = e.target.closest("[data-ov-node]");
  if (chip && grid.contains(chip)) {
    app.openNode(chip.dataset.ovNode, { push: true });
    return;
  }
  const open = e.target.closest("[data-ov-open]");
  if (open && grid.contains(open)) app.openSubject(open.dataset.ovOpen, { push: true });
}
