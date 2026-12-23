// Mind map layout/rendering, pan/zoom camera, auto-fold, and branch reveal.

import { editedIds } from "./derived.js";
import { assignSidesEven, assignSidesRight, layoutMap } from "./layout.js";
import { ancestorIds, editCount, subtreeIds } from "./model.js";
import { renderNav, syncSourceFilterNotice, updateHint } from "./nav.js";
import { escapeHtml, highlightTitle } from "./notes.js";
import { expandSubtree, syncSurface } from "./outline-view.js";
import { AUTOFOLD_KEY } from "./progress.js";
import { select, subjectBySlug, subjectCountFor, topicCountLabel } from "./router.js";
import { $, app, els, nodeButtons, PALETTE, state, ui } from "./state.js";
import { clamp } from "./ui-kit.js";

export function layoutRoot() {
  if (!state.index) return null;
  if (state.mode === "subject" && state.focusId && state.index.byId.has(state.focusId)) {
    return state.focusId;
  }
  return state.index.rootId;
}

export function sidesForCurrentView(rootId) {
  const id = rootId || layoutRoot() || state.index.rootId;
  if (state.mode === "overview") return assignSidesEven(id, state.index.children);
  return assignSidesRight(id, state.index.children);
}

export function showingMap() {
  return state.mode === "subject" && state.viewMode !== "outline";
}

export function measureOf(id) {
  const node = state.index.byId.get(id);
  const root = id === layoutRoot();
  const overviewSubject = state.mode === "overview" && id !== state.index.rootId;
  const kids = visibleKids(id);
  const badge = !root && !overviewSubject && kids.length > 0;
  const font = root
    ? '600 18px Newsreader, "Iowan Old Style", Palatino, Georgia, serif'
    : '600 14px Inter, "Segoe UI", Helvetica, Arial, sans-serif';
  if (!ui.measureCtx) ui.measureCtx = document.createElement("canvas").getContext("2d");
  ui.measureCtx.font = font;
  const textW = ui.measureCtx.measureText(node?.title || "").width;
  if (overviewSubject) {
    const countLabel = topicCountLabel(subjectCountFor(id));
    ui.measureCtx.font = '600 12px Inter, "Segoe UI", Helvetica, Arial, sans-serif';
    const countW = ui.measureCtx.measureText(countLabel).width;
    return {
      w: Math.round(Math.min(320, Math.max(168, Math.max(textW, countW) + 56))),
      h: 72,
    };
  }
  const chrome = (root ? 40 : 42) + (badge ? 40 : 0);
  const max = root ? 380 : 260;
  const min = root ? 168 : 108;
  return {
    w: Math.round(Math.min(max, Math.max(min, textW + chrome))),
    h: root ? 54 : 40,
  };
}

export function visibleKids(id) {
  if (state.mode === "overview" && id !== state.index.rootId) return [];
  const kids = state.index.children.get(id) || [];
  if (!state.filter) return kids;
  return kids.filter((kid) => state.filter.has(kid));
}

export function passes(id) {
  if (!state.filter) return true;
  return state.filter.has(id);
}

export function branchColor(id) {
  if (!state.index || id === state.index.rootId) return "#1f2a2e";
  let cur = id;
  const seen = new Set();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    if (state.colors.has(cur)) return state.colors.get(cur);
    cur = state.index.byId.get(cur)?.parentId;
  }
  return PALETTE[0];
}

export function draw() {
  ui.pathKeep = pathKeepSet();
  const rootId = layoutRoot();
  const sides = state.viewSides && state.viewSides.size ? state.viewSides : state.sides;
  if (showingMap() || state.mode === "overview") {
    state.positions = layoutMap({
      rootId,
      children: state.index.children,
      measure: measureOf,
      isOpen: (id) => id === rootId || state.expanded.has(id),
      kidsOf: visibleKids,
      sides,
      colors: state.colors,
    });
    drawEdges();
    drawNodes();
  }
  const shown = state.positions.size;
  const allTotal = state.index.byId.size;
  const subject = subjectBySlug(state.slug);
  const focus = state.mode === "subject" ? (state.focusId || subject?.rootId) : null;
  const viewTotal = focus ? subtreeIds(state.index, focus).length : allTotal;
  const subjectN = state.subjects.length;
  if (state.doc || state.query) {
    els.count.textContent = `${shown} shown · ${allTotal} topics`;
  } else if (state.mode === "overview") {
    els.count.textContent = `${subjectN} subjects · ${allTotal} topics`;
  } else if (focus && focus !== subject?.rootId) {
    const title = state.index.byId.get(focus)?.title || "Branch";
    els.count.textContent = `${title} · ${topicCountLabel(viewTotal)}`;
  } else {
    els.count.textContent = topicCountLabel(viewTotal);
  }
  const n = editCount(state.edits);
  els.editsBtn.textContent = n ? `Edits ${n}` : "Edits";
  els.editsBtn.classList.toggle("has-edits", n > 0);
  const panelOpen = Boolean(state.selected);
  els.panel.classList.toggle("open", panelOpen);
  document.body.classList.toggle("panel-open", panelOpen);
  document.body.classList.toggle("overview-mode", state.mode === "overview");
  document.body.classList.toggle("outline-mode", state.mode === "subject" && state.viewMode === "outline");
  syncSurface();
  if (els.panelResizer) els.panelResizer.hidden = !app.isDesktopPanel() || !panelOpen;
  if (state._panelWasOpen !== panelOpen && !state.userMoved) {
    requestAnimationFrame(() => { if (!state.userMoved) fit(); });
  }
  state._panelWasOpen = panelOpen;
  updateHint();
  renderNav();
  syncSourceFilterNotice();
}

export function drawEdges() {
  const paths = [];
  for (const pos of state.positions.values()) {
    if (!pos.parentId) continue;
    const parent = state.positions.get(pos.parentId);
    if (!parent) continue;
    const a = edgePoint(parent, pos.x, pos.y);
    const b = edgePoint(pos, parent.x, parent.y);
    const dx = b.x - a.x;
    const c1 = a.x + dx * 0.55;
    const c2 = b.x - dx * 0.55;
    const pathClass = edgePathClass(pos.id, pos.parentId);
    const classAttr = pathClass ? ` class="${pathClass}"` : "";
    paths.push(
      `<path${classAttr} d="M ${a.x.toFixed(1)} ${a.y.toFixed(1)} C ${c1.toFixed(1)} ${a.y.toFixed(1)}, ${c2.toFixed(1)} ${b.y.toFixed(1)}, ${b.x.toFixed(1)} ${b.y.toFixed(1)}" stroke="${pos.color}" />`
    );
  }
  let minX = -400;
  let minY = -400;
  let maxX = 400;
  let maxY = 400;
  for (const p of state.positions.values()) {
    minX = Math.min(minX, p.x - p.w / 2 - 80);
    maxX = Math.max(maxX, p.x + p.w / 2 + 80);
    minY = Math.min(minY, p.y - p.h / 2 - 80);
    maxY = Math.max(maxY, p.y + p.h / 2 + 80);
  }
  const svg = els.edges;
  svg.setAttribute("viewBox", `${minX} ${minY} ${maxX - minX} ${maxY - minY}`);
  svg.style.left = `${minX}px`;
  svg.style.top = `${minY}px`;
  svg.style.width = `${maxX - minX}px`;
  svg.style.height = `${maxY - minY}px`;
  svg.innerHTML = paths.join("");
}

export function edgePoint(node, tx, ty) {
  const dx = tx - node.x;
  const dy = ty - node.y;
  const a = node.w / 2 + 1;
  const b = node.h / 2 + 1;
  const len = Math.hypot(dx / a, dy / b) || 1;
  return { x: node.x + dx / len, y: node.y + dy / len };
}

export function drawNodes() {
  const seen = new Set();
  const hits = new Set(state.hits);
  const current = state.hits[state.hitCursor];
  const touched = editedIds();
  for (const [id, pos] of state.positions) {
    seen.add(id);
    let btn = nodeButtons.get(id);
    const fresh = !btn;
    if (!btn) {
      btn = document.createElement("button");
      btn.type = "button";
      btn.className = "node";
      btn.dataset.id = id;
      nodeButtons.set(id, btn);
      els.nodes.appendChild(btn);
    }
    const node = state.index.byId.get(id);
    const root = id === layoutRoot();
    const overviewSubject = state.mode === "overview" && id !== state.index.rootId;
    const kids = visibleKids(id);
    const open = state.expanded.has(id);
    btn.classList.toggle("root", root);
    btn.classList.toggle("overview-subject", overviewSubject);
    btn.classList.toggle("selected", id === state.selected);
    btn.classList.toggle("match", hits.has(id));
    btn.classList.toggle("current", id === current);
    btn.classList.toggle("edited", touched.has(id));
    btn.classList.toggle("dim", state.query.trim().length >= 2 && !hits.has(id) && !state.hitAncestors.has(id));
    btn.classList.toggle("path-dim", Boolean(ui.pathKeep) && !ui.pathKeep.has(id));
    btn.style.left = `${pos.x}px`;
    btn.style.top = `${pos.y}px`;
    btn.style.width = `${pos.w}px`;
    btn.style.height = `${pos.h}px`;
    btn.style.setProperty("--c", pos.color);
    btn.setAttribute("aria-pressed", id === state.selected ? "true" : "false");
    btn.title = overviewSubject
      ? `${node.title} · ${topicCountLabel(subjectCountFor(id))}`
      : node.title;
    const badge = !root && !overviewSubject && kids.length
      ? `<span class="badge">${open ? "–" : `+${kids.length}`}</span>`
      : "";
    const dot = root ? "" : `<span class="dot" aria-hidden="true"></span>`;
    const label = `<span class="label">${highlightTitle(node.title, state.query)}</span>`;
    const count = overviewSubject
      ? `<span class="topic-count">${escapeHtml(topicCountLabel(subjectCountFor(id)))}</span>`
      : "";
    const html = overviewSubject
      ? `<span class="overview-title">${dot}${label}</span>${count}`
      : `${dot}${label}${badge}`;
    if (btn.dataset.html !== html) {
      btn.innerHTML = html;
      btn.dataset.html = html;
    }
    if (fresh && !overviewSubject) btn.classList.add("enter");
  }
  for (const [id, btn] of nodeButtons) {
    if (!seen.has(id)) {
      btn.remove();
      nodeButtons.delete(id);
    }
  }
}

export function applyCam() {
  els.world.style.transform = `translate(${state.cam.x}px, ${state.cam.y}px) scale(${state.cam.k})`;
  els.zoomLabel.textContent = `${Math.round(state.cam.k * 100)}%`;
}

export function zoomAt(sx, sy, nextK) {
  const k = clamp(nextK, 0.08, 2.4);
  const wx = (sx - state.cam.x) / state.cam.k;
  const wy = (sy - state.cam.y) / state.cam.k;
  state.cam.k = k;
  state.cam.x = sx - wx * k;
  state.cam.y = sy - wy * k;
  applyCam();
}

export function fit(idSet) {
  const rect = els.viewport.getBoundingClientRect();
  if (rect.width < 20 || rect.height < 20) return;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let any = false;
  for (const [id, p] of state.positions) {
    if (idSet && !idSet.has(id)) continue;
    any = true;
    minX = Math.min(minX, p.x - p.w / 2);
    maxX = Math.max(maxX, p.x + p.w / 2);
    minY = Math.min(minY, p.y - p.h / 2);
    maxY = Math.max(maxY, p.y + p.h / 2);
  }
  if (!any) return;
  const padL = 28;
  const padR = 28;
  const padT = 24;
  const padB = 96;
  const bw = Math.max(40, maxX - minX);
  const bh = Math.max(40, maxY - minY);
  const k = clamp(Math.min((rect.width - padL - padR) / bw, (rect.height - padT - padB) / bh), 0.08, 1.15);
  state.cam.k = k;
  state.cam.x = padL + (rect.width - padL - padR - bw * k) / 2 - minX * k;
  state.cam.y = padT + (rect.height - padT - padB - bh * k) / 2 - minY * k;
  applyCam();
}

export function ensureVisible(id) {
  const p = state.positions.get(id);
  if (!p) return;
  const rect = els.viewport.getBoundingClientRect();
  const sx = state.cam.x + p.x * state.cam.k;
  const sy = state.cam.y + p.y * state.cam.k;
  const m = 48;
  if (sx < m || sy < m || sx > rect.width - m || sy > rect.height - m) {
    state.cam.x = rect.width / 2 - p.x * state.cam.k;
    state.cam.y = rect.height / 2 - p.y * state.cam.k;
    applyCam();
  }
}

export function revealBranch(id) {
  const extra = [];
  if (state.positions.has(id)) extra.push(id);
  if (state.expanded.has(id)) {
    for (const kid of visibleKids(id)) if (state.positions.has(kid)) extra.push(kid);
  }
  const rect = els.viewport.getBoundingClientRect();
  if (rect.width < 20 || !extra.length) return;
  const outside = (nid) => {
    const p = state.positions.get(nid);
    const sx = state.cam.x + p.x * state.cam.k;
    const sy = state.cam.y + p.y * state.cam.k;
    const hw = (p.w / 2) * state.cam.k + 16;
    const hh = (p.h / 2) * state.cam.k + 16;
    return sx - hw < 0 || sy - hh < 0 || sx + hw > rect.width || sy + hh > rect.height;
  };
  if (!extra.some(outside)) return;
  // Keep whatever is already on screen, and pull the new pills into that same view.
  let minX = (0 - state.cam.x) / state.cam.k;
  let minY = (0 - state.cam.y) / state.cam.k;
  let maxX = (rect.width - state.cam.x) / state.cam.k;
  let maxY = (rect.height - state.cam.y) / state.cam.k;
  for (const nid of extra) {
    const p = state.positions.get(nid);
    minX = Math.min(minX, p.x - p.w / 2 - 28);
    maxX = Math.max(maxX, p.x + p.w / 2 + 28);
    minY = Math.min(minY, p.y - p.h / 2 - 28);
    maxY = Math.max(maxY, p.y + p.h / 2 + 28);
  }
  const pad = 32;
  const bw = Math.max(40, maxX - minX);
  const bh = Math.max(40, maxY - minY);
  state.cam.k = clamp(Math.min((rect.width - pad) / bw, (rect.height - pad) / bh, state.cam.k), 0.12, 1.15);
  state.cam.x = (rect.width - (minX + maxX) * state.cam.k) / 2;
  state.cam.y = (rect.height - (minY + maxY) * state.cam.k) / 2;
  applyCam();
}

export function pathKeepSet() {
  if (state.mode !== "subject" || !state.selected || !state.index?.byId.has(state.selected)) return null;
  if ((state.query || "").trim().length >= 2) return null;
  const keep = new Set(ancestorIds(state.index, state.selected));
  keep.add(state.selected);
  const root = layoutRoot();
  const open = state.selected === root || state.expanded.has(state.selected);
  if (open) {
    for (const kid of visibleKids(state.selected)) keep.add(kid);
  }
  return keep;
}

export function edgePathClass(childId, parentId) {
  if (!ui.pathKeep) return "";
  return ui.pathKeep.has(childId) && ui.pathKeep.has(parentId) ? "path-active" : "path-dim";
}

export function collapseExpandedSubtree(id) {
  if (!state.index || !id) return;
  const stack = [id];
  const seen = new Set();
  while (stack.length) {
    const cur = stack.pop();
    if (seen.has(cur)) continue;
    seen.add(cur);
    state.expanded.delete(cur);
    for (const kid of state.index.children.get(cur) || []) stack.push(kid);
  }
}

export function foldSiblingsOf(id) {
  const parentId = state.index.byId.get(id)?.parentId;
  if (!parentId) return;
  for (const sib of state.index.children.get(parentId) || []) {
    if (sib !== id) collapseExpandedSubtree(sib);
  }
}

export function autoFoldAlongPath(id) {
  if (!state.autoFold || !state.index || !id) return;
  if ((state.query || "").trim().length >= 2) return;
  const root = layoutRoot();
  const chain = [...ancestorIds(state.index, id)].reverse();
  if (id !== root) chain.push(id);
  for (const cur of chain) {
    if (!cur || cur === root || cur === state.index.rootId) continue;
    foldSiblingsOf(cur);
  }
}

export function setAutoFold(on) {
  state.autoFold = Boolean(on);
  try { localStorage.setItem(AUTOFOLD_KEY, state.autoFold ? "1" : "0"); } catch { /* ignore */ }
  syncAutoFoldButtons();
  if (state.autoFold && state.selected && state.mode === "subject") {
    autoFoldAlongPath(state.selected);
    draw();
    if (showingMap() && !state.userMoved) requestAnimationFrame(() => fit());
  }
}

export function syncAutoFoldButtons() {
  const on = state.autoFold !== false;
  for (const id of ["autofold-btn", "outline-autofold"]) {
    const btn = $(id);
    if (!btn) continue;
    btn.setAttribute("aria-pressed", on ? "true" : "false");
  }
}

export function wireCamera() {
  const active = new Map();
  let gesture = null;
  let lastTap = { id: null, t: 0 };

  els.viewport.addEventListener("pointerdown", (e) => {
    if (e.button != null && e.button !== 0) return;
    const node = e.target.closest?.(".node");
    active.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (active.size === 1) {
      gesture = {
        type: "pan",
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        camx: state.cam.x,
        camy: state.cam.y,
        moved: false,
        nodeId: node?.dataset.id || null,
      };
    }
  });
  els.viewport.addEventListener("pointermove", (e) => {
    if (!active.has(e.pointerId)) return;
    active.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (active.size >= 2) {
      const pts = [...active.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      const rect = els.viewport.getBoundingClientRect();
      const mid = {
        x: (pts[0].x + pts[1].x) / 2 - rect.left,
        y: (pts[0].y + pts[1].y) / 2 - rect.top,
      };
      if (!gesture || gesture.type !== "pinch") {
        gesture = { type: "pinch", dist, cam: { ...state.cam }, mid };
      }
      const k = clamp(gesture.cam.k * (dist / gesture.dist), 0.08, 2.4);
      const wx = (gesture.mid.x - gesture.cam.x) / gesture.cam.k;
      const wy = (gesture.mid.y - gesture.cam.y) / gesture.cam.k;
      state.cam.k = k;
      state.cam.x = mid.x - wx * k;
      state.cam.y = mid.y - wy * k;
      state.userMoved = true;
      applyCam();
      return;
    }
    if (!gesture || gesture.type !== "pan" || gesture.id !== e.pointerId) return;
    const dx = e.clientX - gesture.x;
    const dy = e.clientY - gesture.y;
    if (!gesture.moved && Math.hypot(dx, dy) > 5) {
      gesture.moved = true;
      els.viewport.setPointerCapture(e.pointerId);
    }
    if (gesture.moved) {
      state.cam.x = gesture.camx + dx;
      state.cam.y = gesture.camy + dy;
      state.userMoved = true;
      applyCam();
    }
  });
  const end = (e) => {
    const g = gesture;
    active.delete(e.pointerId);
    if (g?.type === "pan" && g.id === e.pointerId && !g.moved && g.nodeId && active.size === 0) {
      const now = performance.now();
      if (lastTap.id === g.nodeId && now - lastTap.t < 350) {
        expandSubtree(g.nodeId);
        ensureVisible(g.nodeId);
        lastTap = { id: null, t: 0 };
      } else {
        lastTap = { id: g.nodeId, t: now };
        select(g.nodeId, { toggle: true });
      }
    }
    if (active.size === 0) gesture = null;
  };
  els.viewport.addEventListener("pointerup", end);
  els.viewport.addEventListener("pointercancel", end);
  els.nodes.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const btn = e.target.closest(".node");
    if (!btn) return;
    e.preventDefault();
    select(btn.dataset.id, { toggle: true });
  });

  els.viewport.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const rect = els.viewport.getBoundingClientRect();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      const factor = Math.exp(-dy * 0.0016);
      zoomAt(e.clientX - rect.left, e.clientY - rect.top, state.cam.k * factor);
      state.userMoved = true;
    },
    { passive: false }
  );
}

export function relayoutForFonts() {
  if (!state.index || !state.key) return;
  draw();
  if (!state.userMoved) fit();
}
