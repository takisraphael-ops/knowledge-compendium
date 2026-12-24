// Glossary and Revise overlay navigation and return-state restoration.

import { ensureGlossaryBuilt } from "./derived.js";
import { hideGlossary, isGlossaryVisible, showGlossary } from "./glossary.js";
import { getReviseSnapshot, hideRevise, isReviseVisible, openReviseForScope, openRevisePbq, openReviseReadiness, prepareToLeaveRevise, showRevise } from "./revise.js";
import { formatHash, subjectOfNode } from "./route.js";
import { app, els, state, ui } from "./state.js";

export function captureReturnState() {
  const panel = els.panel;
  const details = panel
    ? [...panel.querySelectorAll("details")].map((d, i) => ({ i, open: d.open, id: d.id || "" }))
    : [];
  const route = app.currentRoute();
  const node = state.selected && state.index?.byId.get(state.selected);
  let title = "Home";
  if (state.mode === "revise") title = "Revise";
  else if (state.mode === "glossary") title = "Glossary";
  else if (node?.title) title = node.title;
  const snap = {
    kind: state.mode === "revise" ? "revise" : state.mode === "glossary" ? "glossary" : (state.selected ? "topic" : "home"),
    route,
    hash: formatHash(route),
    title,
    panelScroll: panel?.scrollTop || 0,
    depthOpen: !!state.depthOpen,
    fullNotesOpen: !!state.fullNotesOpen,
    showOriginal: !!state.showOriginal,
    recallRevealedId: state.recallRevealedId || null,
    details,
    branch: app.subjectBySlug(state.slug)?.slug || state.nodeBranch.get(state.selected) || "",
    selectedId: state.selected,
  };
  if (state.mode === "revise") snap.revise = getReviseSnapshot();
  return snap;
}

export function restorePanelUi(snap) {
  if (!snap || !els.panel) return;
  const list = [...els.panel.querySelectorAll("details")];
  for (const s of snap.details || []) {
    const d = (s.id && els.panel.querySelector("#" + CSS.escape(s.id))) || list[s.i];
    if (d) d.open = !!s.open;
  }
  requestAnimationFrame(() => {
    if (els.panel) els.panel.scrollTop = snap.panelScroll || 0;
  });
}

export function openGlossary({ slug = null, branch = null, push = true } = {}) {
  if (!state.index) return;
  if (isReviseVisible() && !prepareToLeaveRevise()) return;
  const already = state.mode === "glossary";
  const snap = already ? (history.state?.kcReturn || state.glossaryReturn) : captureReturnState();
  if (!already) {
    history.replaceState({ ...(history.state && typeof history.state === "object" ? history.state : {}), kcRestore: snap }, "", location.hash);
  }
  if (isReviseVisible()) hideRevise();
  state.glossaryReturn = snap;
  state.mode = "glossary";
  state.glossSlug = slug || null;
  state.glossBranch = branch || null;
  const hash = formatHash(app.currentRoute());
  const hist = { kcView: "glossary", glossSlug: slug || null, glossBranch: branch || null, kcReturn: snap };
  if (push) history.pushState(hist, "", hash);
  else history.replaceState(hist, "", hash);
  ensureGlossaryBuilt();
  showGlossary({ slug, branch, returnTo: snap && snap.kind !== "glossary" && snap.kind !== "home" ? snap : (snap?.kind === "topic" || snap?.kind === "revise" ? snap : null) });
  app.renderNav();
}

export function leaveGlossary() {
  if (history.state?.kcReturn) {
    history.back();
    return;
  }
  const snap = state.glossaryReturn;
  hideGlossary();
  if (snap?.hash && snap.kind && snap.kind !== "glossary") {
    ui.routeApplying = true;
    history.replaceState({ kcRestore: snap }, "", snap.hash);
    ui.routeApplying = false;
    app.applyRoute({ fitMap: false, restore: snap });
    return;
  }
  app.openOverview({ push: false, fitMap: true });
}

export function openTopicFromGlossary(id) {
  if (!id || !state.index?.byId.has(id)) return;
  hideGlossary();
  state.glossSlug = null;
  state.glossBranch = null;
  const subject = subjectOfNode(state.index, state.subjects, id);
  if (subject) app.openSubject(subject.slug, { selectedId: id, push: true, fitMap: true });
  else app.select(id, { toggle: false, push: true });
}

export function openRevise({ push = true, branchId = null, sectionId = null, dueOnly = false, tab = null, lensId = null, objectiveId = null, pbqId = null } = {}) {
  if (!state.index) return;
  const scoped = Boolean(branchId || sectionId || dueOnly);
  if ((pbqId || tab === "readiness" || scoped) && isReviseVisible() && !prepareToLeaveRevise()) return;
  if (isGlossaryVisible()) hideGlossary();
  if (state.mode !== "revise") state.reviseReturn = app.currentRoute();
  state.mode = "revise";
  state.glossSlug = null;
  state.glossBranch = null;
  if (pbqId) {
    app.writeRoute({ push });
    showRevise({ keepScope: true });
    openRevisePbq(pbqId);
    app.renderNav();
    return;
  }
  if (tab === "readiness") {
    openReviseReadiness({ examVersion: "801", lensId, objectiveId });
    app.writeRoute({ push });
    showRevise({ keepScope: true });
    app.renderNav();
    return;
  }
  if (scoped) openReviseForScope({ branchId, sectionId, dueOnly });
  app.writeRoute({ push });
  showRevise({ keepScope: scoped });
  app.renderNav();
}

export function leaveRevise() {
  const ret = state.reviseReturn;
  state.reviseReturn = null;
  hideRevise();
  if (ret && ret.mode && ret.mode !== "revise") {
    history.back();
    return;
  }
  app.openOverview({ push: false, fitMap: true });
}

export function onGlossaryClick(e) {
  const back = e.target.closest("[data-act=glossary-back]");
  if (back) {
    e.preventDefault();
    leaveGlossary();
    return;
  }
  const home = e.target.closest("[data-act=glossary-home]");
  if (home) {
    e.preventDefault();
    leaveGlossary();
    return;
  }
  const letter = e.target.closest(".gloss-jump-link");
  if (letter && els.glossary.contains(letter)) {
    e.preventDefault();
    const L = letter.dataset.letter;
    const list = els.glossary.querySelector(".gloss-list");
    list?._fillLetter?.(L);
    const id = L === "#" ? "gloss-letter-num" : "gloss-letter-" + L;
    els.glossary.querySelector("#" + CSS.escape(id))?.scrollIntoView({ block: "start" });
    return;
  }
  const topic = e.target.closest("[data-act=open-topic]");
  if (topic && els.glossary.contains(topic)) {
    e.preventDefault();
    openTopicFromGlossary(topic.dataset.id);
  }
}
