// Breadcrumbs, subject switcher, source filter, hint line, and utilities menu.

import { ensureGlossaryBuilt } from "./derived.js";
import { openGlossary } from "./glossary-view.js";
import { getGlossaryEntry } from "./glossary.js";
import { ancestorIds, docLabel, filterHidesChildren } from "./model.js";
import { escapeHtml } from "./notes.js";
import { runSearch, searchIsActive } from "./search-ui.js";
import { $, app, DOC_ORDER, els, state } from "./state.js";

export function updateHint() {
  if (!els.hint) return;
  els.hint.textContent = state.mode === "overview"
    ? "Drag to pan. Pinch or scroll to zoom. Tap a subject to open its map."
    : "Drag to pan. Pinch or scroll to zoom. Tap a topic to open it.";
}

export function activeSourceLabel() {
  const sel = els.docFilter;
  const opt = sel?.selectedOptions?.[0];
  if (sel?.value && opt?.textContent) return opt.textContent.trim();
  return docLabel(state.doc);
}

export function syncSourceFilterNotice() {
  const active = Boolean(state.doc);
  els.docFilter?.classList.toggle("is-active", active);
  const bare = Boolean(state.index) && filterHidesChildren(state.index, state.filter, app.layoutRoot());
  const box = els.sourceEmpty;
  if (!box) return;
  if (!bare) {
    box.hidden = true;
    return;
  }
  if (els.sourceEmptyText) {
    els.sourceEmptyText.textContent = `No topics in this view match the source "${activeSourceLabel()}".`;
  }
  box.hidden = false;
  if (els.hint) els.hint.hidden = true;
}

export function clearSourceFilter() {
  state.doc = "";
  state.filter = null;
  if (els.docFilter) els.docFilter.value = "";
  app.draw();
  if (searchIsActive()) runSearch({ focus: false });
  else {
    state.userMoved = false;
    app.fit();
  }
}

export function renderNav() {
  if (!els.breadcrumb || !state.index) return;
  const crumbs = [];
  crumbs.push({ kind: "home", label: "Home", current: state.mode === "overview" && !state.selected });
  if (state.mode === "revise") {
    crumbs[0].current = false;
    crumbs.push({ kind: "revise", label: "Revise", current: true });
  } else if (state.mode === "glossary") {
    crumbs[0].current = false;
    crumbs.push({ kind: "glossary", label: "Glossary", current: !state.glossSlug });
    if (state.glossSlug) {
      ensureGlossaryBuilt();
      const entry = getGlossaryEntry(state.glossSlug);
      crumbs.push({ kind: "glossary-entry", label: entry?.title || state.glossSlug, current: true });
    }
  } else if (state.mode === "subject" && state.slug) {
    const subject = app.subjectBySlug(state.slug);
    const subjectRoot = subject?.rootId;
    const trailEnd = state.selected || (state.focusId && state.focusId !== subjectRoot ? state.focusId : null);
    const trail = [];
    if (trailEnd && trailEnd !== subjectRoot) {
      const ids = [...ancestorIds(state.index, trailEnd)].reverse();
      for (const id of ids) {
        if (id === state.index.rootId || id === subjectRoot) continue;
        trail.push(id);
      }
      if (state.focusId && state.focusId !== subjectRoot && !trail.includes(state.focusId)) {
        trail.push(state.focusId);
      }
      if (state.selected && state.selected !== subjectRoot && !trail.includes(state.selected)) {
        trail.push(state.selected);
      }
    }
    const subjectCurrent = !trail.length && !state.selected;
    crumbs.push({
      kind: "subject",
      slug: state.slug,
      label: subject?.title || state.slug,
      current: subjectCurrent,
    });
    for (const id of trail) {
      const node = state.index.byId.get(id);
      const isSelected = id === state.selected;
      const isFocus = id === state.focusId && id !== subjectRoot;
      crumbs.push({
        kind: "node",
        id,
        slug: state.slug,
        label: node?.title || id,
        current: isSelected || (isFocus && !state.selected),
        focusable: Boolean((state.index.children.get(id) || []).length) && !isSelected,
      });
    }
  } else if (state.mode === "overview" && state.selected === state.index.rootId) {
    crumbs[0].current = true;
  }
  els.breadcrumb.replaceChildren();
  for (const crumb of crumbs) {
    const li = document.createElement("li");
    if (crumb.current) {
      const span = document.createElement("span");
      span.className = "current";
      span.textContent = crumb.label;
      span.setAttribute("aria-current", "page");
      li.appendChild(span);
    } else {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = crumb.label;
      if (crumb.kind === "home") btn.dataset.nav = "home";
      else if (crumb.kind === "glossary") btn.dataset.nav = "glossary";
      else if (crumb.kind === "subject") {
        btn.dataset.nav = "subject";
        btn.dataset.slug = crumb.slug;
      } else {
        btn.dataset.nav = crumb.focusable ? "focus" : "select";
        btn.dataset.id = crumb.id;
        btn.dataset.slug = crumb.slug;
      }
      li.appendChild(btn);
    }
    els.breadcrumb.appendChild(li);
  }

  if (els.subjectSwitch) {
    const options = [`<option value="">Home overview</option>`];
    for (const subject of state.subjects) {
      options.push(
        `<option value="${escapeHtml(subject.slug)}">${escapeHtml(subject.title)} (${subject.count})</option>`
      );
    }
    const html = options.join("");
    if (els.subjectSwitch.dataset.html !== html) {
      els.subjectSwitch.innerHTML = html;
      els.subjectSwitch.dataset.html = html;
    }
    const want = (state.mode === "subject" || state.mode === "revise") && state.slug ? state.slug : "";
    if (els.subjectSwitch.value !== want) els.subjectSwitch.value = want;
  }
  app.updateViewSwitch();
  document.title = state.mode === "revise"
    ? "Revise · Knowledge Compendium"
    : state.mode === "glossary"
    ? (state.glossSlug && (ensureGlossaryBuilt(), getGlossaryEntry(state.glossSlug))
      ? `${getGlossaryEntry(state.glossSlug).title} · Glossary`
      : "Glossary · Knowledge Compendium")
    : state.mode === "subject" && app.subjectBySlug(state.slug)
    ? `${app.subjectBySlug(state.slug).title} · Knowledge Compendium`
    : (state.index.byId.get(state.index.rootId)?.title || "Knowledge Compendium");
}

export function onBreadcrumbClick(e) {
  const btn = e.target.closest("button[data-nav]");
  if (!btn || !els.breadcrumb.contains(btn)) return;
  const nav = btn.dataset.nav;
  if (nav === "home") app.openOverview({ push: true });
  else if (nav === "glossary") openGlossary({ push: true });
  else if (nav === "subject") app.openSubject(btn.dataset.slug, { push: true });
  else if (nav === "focus") app.openSubject(btn.dataset.slug || state.slug, { focusId: btn.dataset.id, push: true });
  else if (nav === "select") app.select(btn.dataset.id, { toggle: false, push: true });
}

export function onSubjectSwitch(e) {
  const slug = e.target.value;
  if (!slug) app.openOverview({ push: true });
  else app.openSubject(slug, { push: true });
}

export function fillDocFilter() {
  const prev = state.doc;
  const counts = new Map();
  for (const node of state.index.byId.values()) {
    for (const doc of node.docs || []) counts.set(doc, (counts.get(doc) || 0) + 1);
  }
  const known = Object.keys(DOC_ORDER);
  const codes = [...counts.keys()].sort((a, b) => {
    const ia = known.indexOf(a);
    const ib = known.indexOf(b);
    if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    return a.localeCompare(b);
  });
  const options = [`<option value="">All sources</option>`];
  for (const code of codes) {
    options.push(
      `<option value="${escapeHtml(code)}">${escapeHtml(docLabel(code))} (${counts.get(code)})</option>`
    );
  }
  els.docFilter.innerHTML = options.join("");
  if ([...counts.keys()].includes(prev) || prev === "") els.docFilter.value = prev;
  else {
    state.doc = "";
    state.filter = null;
  }
}

export function setUtilMenu(open) {
  if (!els.utilMenu) return;
  els.utilMenu.hidden = !open;
  els.utilToggle?.setAttribute("aria-expanded", open ? "true" : "false");
}

export function closeUtilMenu() {
  setUtilMenu(false);
}

export function paintSearchHint() {
  const chord = $("search-kbd-chord");
  if (!chord) return;
  const platform = navigator.platform || "";
  const ua = navigator.userAgent || "";
  const apple = /Mac|iPhone|iPad|iPod/.test(platform) || /Mac OS/.test(ua);
  chord.textContent = apple ? "⌘K" : "Ctrl K";
}
