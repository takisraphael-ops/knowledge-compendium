// Inline diagram enlargement lightbox (<dialog closedby="any">) with zoom
// controls, keyboard shortcuts, and focus restoration.

import { inertExplodedClone } from "./exploded.js";
import { LIGHTBOX_ZOOMS, stepLightboxZoom } from "./reader-enhance.js";
import { $, ui } from "./state.js";

let currentZoom = 100;
let lightboxWired = false;

export function diagramHit(event) {
  if (event.button != null && event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  if (event.target.closest?.("a, summary, input, textarea, select, label")) return null;
  const zoom = event.target.closest?.(".kc-diagram-zoom");
  if (zoom) {
    const figure = zoom.closest("figure.kc-diagram");
    const plate = figure?.querySelector(".kc-diagram-plate") || zoom.closest(".kc-diagram-plate");
    return plate ? { plate, trigger: zoom } : null;
  }
  if (event.target.closest?.("button")) return null;
  if (event.target.closest?.("figure.kc-exploded [data-part]")) return null;
  const plate = event.target.closest?.(".kc-diagram-plate");
  if (!plate) return null;
  const figure = plate.closest("figure.kc-diagram");
  return { plate, trigger: figure?.querySelector(".kc-diagram-zoom") || plate };
}

export function isDiagramShown(el) {
  if (!el || typeof getComputedStyle !== "function") return false;
  for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (!style) return false;
    if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
  }
  if (el instanceof HTMLElement && el.offsetParent === null) {
    const pos = getComputedStyle(el).position;
    if (pos !== "fixed" && pos !== "sticky") return false;
  }
  return true;
}

export function isDiagramLightboxOpen() {
  const box = $("diagram-lightbox");
  if (!box) return false;
  if (box.tagName === "DIALOG") return Boolean(box.open);
  return !box.hidden;
}

export function lightboxFocusables() {
  const root = $("diagram-lightbox");
  if (!root || !isDiagramLightboxOpen()) return [];
  return [...root.querySelectorAll("button, a[href], [tabindex]:not([tabindex='-1'])")].filter((el) => {
    if (el.hidden || el.disabled) return false;
    if (el.getAttribute("aria-hidden") === "true") return false;
    return true;
  });
}

export function diagramSvg(plate) {
  const figure = plate?.closest?.("figure.kc-diagram") || plate;
  const scrolls = [...(figure?.querySelectorAll(".kc-diagram-scroll") || [])];
  for (const scroll of scrolls) {
    if (!isDiagramShown(scroll)) continue;
    const svg = [...scroll.querySelectorAll("svg")].find((node) => !node.closest(".kc-diagram-zoom") && isDiagramShown(node));
    if (svg) return svg;
  }
  const loose = [...(figure?.querySelectorAll("svg") || [])].filter((node) => !node.closest(".kc-diagram-zoom"));
  return loose.find((node) => isDiagramShown(node)) || null;
}

function applyLightboxZoom(nextZoom) {
  const clamped = LIGHTBOX_ZOOMS.includes(nextZoom) ? nextZoom : stepLightboxZoom(nextZoom, 0);
  currentZoom = clamped;
  const stage = $("diagram-lightbox-stage");
  if (stage?.style) {
    stage.style.setProperty("--kc-zoom", String(clamped));
  }
  const pct = $("diagram-zoom-pct");
  if (pct) pct.textContent = `${clamped}%`;
  const outBtn = $("diagram-zoom-out");
  const inBtn = $("diagram-zoom-in");
  const resetBtn = $("diagram-zoom-reset");
  if (outBtn) outBtn.disabled = clamped <= LIGHTBOX_ZOOMS[0];
  if (inBtn) inBtn.disabled = clamped >= LIGHTBOX_ZOOMS[LIGHTBOX_ZOOMS.length - 1];
  if (resetBtn) resetBtn.disabled = clamped === 100;
  return clamped;
}

function cleanupLightbox() {
  const stage = $("diagram-lightbox-stage");
  const body = $("diagram-lightbox-body");
  if (stage) stage.replaceChildren();
  else if (body) body.replaceChildren();
  applyLightboxZoom(100);
  const app = $("app");
  const gate = $("gate");
  if (app && app.inert) app.inert = false;
  if (gate && gate.inert) gate.inert = false;
  const back = ui.diagramReturnFocus;
  ui.diagramReturnFocus = null;
  if (back instanceof HTMLElement && document.contains(back)) back.focus();
}

export function wireDiagramLightbox() {
  const box = $("diagram-lightbox");
  if (!box || lightboxWired) return;
  lightboxWired = true;
  if (box.tagName === "DIALOG") {
    box.addEventListener("close", cleanupLightbox);
    box.addEventListener("cancel", (e) => {
      e.preventDefault();
      closeDiagramLightbox();
    });
    // Safari fallback for <dialog closedby="any"> light-dismiss on backdrop click.
    if (typeof HTMLDialogElement !== "undefined" && !("closedBy" in HTMLDialogElement.prototype)) {
      let downOutside = false;
      const isOutside = (ev) => {
        const inner = box.querySelector(".diagram-lightbox-dialog") || box;
        const r = inner.getBoundingClientRect();
        return ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom;
      };
      box.addEventListener("pointerdown", (ev) => {
        downOutside = box.open && isOutside(ev);
      });
      box.addEventListener("pointerup", (ev) => {
        if (downOutside && box.open && isOutside(ev)) closeDiagramLightbox();
        downOutside = false;
      });
    }
  }
}

export function openDiagramLightbox(plate, trigger) {
  const svg = diagramSvg(plate);
  const box = $("diagram-lightbox");
  const body = $("diagram-lightbox-body");
  const stage = $("diagram-lightbox-stage");
  const host = stage || body;
  if (!svg || !box || !host) return;
  wireDiagramLightbox();
  host.replaceChildren(inertExplodedClone(svg.cloneNode(true)));
  applyLightboxZoom(100);
  if (body) {
    body.scrollTop = 0;
    body.scrollLeft = 0;
  }
  const caption = plate.closest("figure")?.querySelector("figcaption")?.textContent?.replace(/\s+/g, " ").trim();
  const title = $("diagram-lightbox-title");
  if (title) title.textContent = caption || "Diagram";
  ui.diagramReturnFocus = trigger instanceof HTMLElement ? trigger : document.activeElement;
  if (box.tagName === "DIALOG" && typeof box.showModal === "function") {
    if (!box.open) box.showModal();
  } else {
    const app = $("app");
    const gate = $("gate");
    if (app) app.inert = true;
    if (gate) gate.inert = true;
    box.hidden = false;
  }
  ($("diagram-lightbox-close") || box.querySelector("[data-diagram-close]"))?.focus();
}

export function closeDiagramLightbox() {
  const box = $("diagram-lightbox");
  if (!box || !isDiagramLightboxOpen()) return;
  if (box.tagName === "DIALOG" && typeof box.close === "function") {
    box.close();
    return;
  }
  box.hidden = true;
  cleanupLightbox();
}

export function onDiagramClick(event) {
  const hit = diagramHit(event);
  if (!hit) return;
  event.preventDefault();
  openDiagramLightbox(hit.plate, hit.trigger);
}

export function onDiagramLightboxClick(event) {
  const box = $("diagram-lightbox");
  if (!box || !isDiagramLightboxOpen()) return;
  const zoomBtn = event.target.closest?.("[data-diagram-zoom]");
  if (zoomBtn) {
    const act = zoomBtn.dataset.diagramZoom;
    if (act === "in") applyLightboxZoom(stepLightboxZoom(currentZoom, 1));
    else if (act === "out") applyLightboxZoom(stepLightboxZoom(currentZoom, -1));
    else if (act === "reset") applyLightboxZoom(100);
    return;
  }
  if (event.target === box || event.target.closest?.("[data-diagram-close]")) {
    closeDiagramLightbox();
  }
}

export function onDiagramLightboxKey(event) {
  const box = $("diagram-lightbox");
  if (!box || !isDiagramLightboxOpen()) return;
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    closeDiagramLightbox();
    return;
  }
  if (event.key === "+" || event.key === "=") {
    event.preventDefault();
    event.stopPropagation();
    applyLightboxZoom(stepLightboxZoom(currentZoom, 1));
    return;
  }
  if (event.key === "-" || event.key === "_") {
    event.preventDefault();
    event.stopPropagation();
    applyLightboxZoom(stepLightboxZoom(currentZoom, -1));
    return;
  }
  if (event.key === "0") {
    event.preventDefault();
    event.stopPropagation();
    applyLightboxZoom(100);
    return;
  }
  if (event.key === "Enter" || event.key === " ") return;
  if (event.key === "Tab") {
    if (box.tagName === "DIALOG" && box.open) return;
    const items = lightboxFocusables();
    if (!items.length) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !box.contains(active))) {
      event.preventDefault();
      event.stopPropagation();
      last.focus();
    } else if (!event.shiftKey && (active === last || !box.contains(active))) {
      event.preventDefault();
      event.stopPropagation();
      first.focus();
    }
    return;
  }
  event.preventDefault();
  event.stopPropagation();
}
