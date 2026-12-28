// Delegated Hover-Peek preview popover controller for internal topic links.
// Uses popover="manual" when supported (with hidden fallback), role="tooltip"
// + aria-describedby (never moving focus), fine-pointer hover intent delays,
// keyboard focus-visible support, and instant dismissal on click/scroll/Esc.
//
// Layering rule: imports only ./knowledge-graph.js and ./reader-polish.js
// (zero state.js dependency).

import { computePeekPosition, renderLinkPeekHtml, resolveLinkTargetId } from "./knowledge-graph.js";
import { subjectAccentVar } from "./reader-polish.js";

const PEEK_ID = "kc-link-peek";
const OPEN_DELAY_MS = 220;
const SWITCH_DELAY_MS = 90;
const FOCUS_DELAY_MS = 120;
const CLOSE_DELAY_MS = 160;

let cardEl = null;
let activeAnchor = null;
let pendingAnchor = null;
let openTimer = 0;
let closeTimer = 0;
let open = false;
let lastInputKeyboard = false;
let wired = false;
let cfg = { panelEl: null, getTargetMeta: null, getCurrentNodeId: null };

const supportsPopover = () =>
  typeof HTMLElement !== "undefined" && Object.hasOwn(HTMLElement.prototype, "popover");

function canHoverFine() {
  return typeof window !== "undefined" && Boolean(window.matchMedia?.("(hover: hover) and (pointer: fine)").matches);
}

function ensureCard() {
  if (cardEl && document.contains(cardEl)) return cardEl;
  let el = document.getElementById(PEEK_ID);
  if (!el) {
    el = document.createElement("div");
    el.id = PEEK_ID;
    el.className = "kc-link-peek";
    el.setAttribute("role", "tooltip");
    el.hidden = true;
    if (supportsPopover()) el.setAttribute("popover", "manual");
    document.body.appendChild(el);
  }
  el.addEventListener("pointerenter", () => clearTimeout(closeTimer));
  el.addEventListener("pointerleave", (e) => {
    if (e.relatedTarget && activeAnchor && activeAnchor.contains(e.relatedTarget)) return;
    scheduleClose();
  });
  cardEl = el;
  return el;
}

function clearTimers() {
  clearTimeout(openTimer);
  clearTimeout(closeTimer);
  openTimer = 0;
  closeTimer = 0;
  pendingAnchor = null;
}

function restoreDescribedBy(anchor) {
  if (!anchor) return;
  if (anchor.getAttribute("aria-describedby") === PEEK_ID) {
    anchor.removeAttribute("aria-describedby");
  }
}

function findPeekLink(target) {
  const panelEl = cfg.panelEl;
  if (!panelEl || !target?.closest) return null;
  const a = target.closest("a[href]");
  if (!a || !panelEl.contains(a)) return null;
  if (a.classList.contains("kc-abbr") || a.classList.contains("kc-abbr-tip-link")) return null;
  if (a.getAttribute("target") === "_blank") return null;
  const rawId = a.dataset.nodeId || resolveLinkTargetId(a.getAttribute("href"), location.origin);
  if (!rawId || rawId === cfg.getCurrentNodeId?.()) return null;
  const meta = cfg.getTargetMeta?.(rawId);
  if (!meta) return null;
  return { anchor: a, id: rawId, meta };
}

function showPeek(anchor, meta) {
  if (!anchor || !document.contains(anchor)) return;
  clearTimers();
  const el = ensureCard();
  if (activeAnchor && activeAnchor !== anchor) restoreDescribedBy(activeAnchor);
  activeAnchor = anchor;
  if (!anchor.hasAttribute("aria-describedby")) {
    anchor.setAttribute("aria-describedby", PEEK_ID);
  }
  el.style.setProperty("--peek-accent", subjectAccentVar(meta.subjectSlug || meta.subjectId));
  el.innerHTML = renderLinkPeekHtml(meta);
  el.style.left = "0px";
  el.style.top = "0px";
  el.hidden = false;
  if (supportsPopover()) {
    try {
      if (!el.matches(":popover-open")) el.showPopover();
    } catch { /* fallback uses hidden attribute */ }
  }
  const rect = anchor.getBoundingClientRect();
  const pos = computePeekPosition(
    rect,
    { width: el.offsetWidth || 320, height: el.offsetHeight || 140 },
    { width: window.innerWidth, height: window.innerHeight }
  );
  el.style.left = `${pos.left}px`;
  el.style.top = `${pos.top}px`;
  el.dataset.placement = pos.placement;
  open = true;
}

function scheduleOpen(anchor, meta, delayMs) {
  clearTimeout(closeTimer);
  closeTimer = 0;
  if (open && activeAnchor === anchor) return;
  if (pendingAnchor === anchor && openTimer) return;
  clearTimeout(openTimer);
  pendingAnchor = anchor;
  openTimer = setTimeout(() => {
    openTimer = 0;
    pendingAnchor = null;
    showPeek(anchor, meta);
  }, delayMs);
}

function scheduleClose() {
  clearTimeout(openTimer);
  openTimer = 0;
  pendingAnchor = null;
  clearTimeout(closeTimer);
  closeTimer = setTimeout(hideLinkPeek, CLOSE_DELAY_MS);
}

export function isLinkPeekOpen() {
  return open;
}

export function hideLinkPeek() {
  clearTimers();
  restoreDescribedBy(activeAnchor);
  activeAnchor = null;
  open = false;
  if (typeof document === "undefined" || !cardEl) return;
  if (supportsPopover()) {
    try {
      if (cardEl.matches(":popover-open")) cardEl.hidePopover();
    } catch { /* ignore */ }
  }
  cardEl.hidden = true;
}

export function initLinkPeek({ panelEl, getTargetMeta, getCurrentNodeId } = {}) {
  cfg = { panelEl, getTargetMeta, getCurrentNodeId };
  if (typeof document === "undefined" || !panelEl || wired) return;
  wired = true;
  ensureCard();

  document.addEventListener("keydown", (e) => {
    if (e.key === "Tab" || e.key.startsWith("Arrow") || e.key === "Shift") {
      lastInputKeyboard = true;
    }
  }, true);
  document.addEventListener("pointerdown", () => {
    lastInputKeyboard = false;
  }, true);

  panelEl.addEventListener("pointerover", (e) => {
    if (!canHoverFine() || e.pointerType === "touch" || e.pointerType === "pen") return;
    const hit = findPeekLink(e.target);
    if (!hit) return;
    scheduleOpen(hit.anchor, hit.meta, open ? SWITCH_DELAY_MS : OPEN_DELAY_MS);
  });

  panelEl.addEventListener("pointerout", (e) => {
    if (!canHoverFine()) return;
    const fromLink = e.target?.closest?.("a[href]");
    if (!fromLink) return;
    const to = e.relatedTarget;
    if (to && (fromLink.contains(to) || to.closest?.(`#${PEEK_ID}`))) return;
    if (fromLink === activeAnchor || fromLink === pendingAnchor) scheduleClose();
  });

  panelEl.addEventListener("focusin", (e) => {
    if (!lastInputKeyboard && !e.target?.matches?.(":focus-visible")) return;
    const hit = findPeekLink(e.target);
    if (!hit) return;
    scheduleOpen(hit.anchor, hit.meta, FOCUS_DELAY_MS);
  });

  panelEl.addEventListener("focusout", (e) => {
    const fromLink = e.target?.closest?.("a[href]");
    if (!fromLink || fromLink !== activeAnchor && fromLink !== pendingAnchor) return;
    const to = e.relatedTarget;
    if (to && (fromLink.contains(to) || to.closest?.(`#${PEEK_ID}`))) return;
    scheduleClose();
  });

  panelEl.addEventListener("click", (e) => {
    if (e.target?.closest?.("a[href]")) hideLinkPeek();
  });

  panelEl.addEventListener("scroll", hideLinkPeek, { passive: true });
  window.addEventListener("hashchange", hideLinkPeek);
  window.addEventListener("popstate", hideLinkPeek);
  window.addEventListener("resize", hideLinkPeek);
}
