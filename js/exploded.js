/**
 * Exploded diagrams: a normal :::diagram whose SVG marks each movable part as
 *
 *   <g data-part="cpu" data-dx="-120" data-dy="-40">
 *     <title>CPU and cooler</title>
 *     <desc>One-line description shown when the part is selected.</desc>
 *     ...shapes and a <text class="kc-x-label"> label...
 *   </g>
 *
 * The SVG is drawn in its exploded (pulled-apart, labelled) layout, so with no
 * JavaScript the figure is an ordinary labelled diagram. data-dx / data-dy are
 * each part's explode offset in SVG user units: the part sits at (-dx, -dy)
 * from its drawn position when assembled. A part <g> must not carry its own
 * transform attribute (the CSS transform would replace it) and must not hold
 * a nested <g>.
 *
 * notes.js gives the figure the extra class "kc-exploded" when a diagram SVG
 * has data-part groups. initExploded() then adds one Explode / Put back button
 * to the figure toolbar, makes each part focusable (Tab, then Enter or Space)
 * and shows the selected part's title and description in a caption line.
 * Movement is a CSS transform transition, switched off under
 * prefers-reduced-motion. Nothing is persisted. No outside libraries.
 *
 * The figure can hold a wide and a narrow SVG (kc-diagram-wide / -narrow);
 * both are driven together, matched by data-part.
 */

const MAX_OFFSET = 2000;

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, n)) : 0;
}

function decode(s) {
  return String(s || "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
}

/**
 * Pure parser (runs in the node selftest): list the parts of one exploded SVG.
 * Returns [{ part, dx, dy, label, caption, ownTransform }].
 */
export function explodedParts(svgSource) {
  const out = [];
  const re = /<g\b([^>]*\bdata-part="([^"]*)"[^>]*)>([\s\S]*?)<\/g>/g;
  let m;
  const src = String(svgSource || "");
  while ((m = re.exec(src))) {
    const attrs = m[1];
    const body = m[3];
    const dx = (attrs.match(/\bdata-dx="([^"]*)"/) || [])[1];
    const dy = (attrs.match(/\bdata-dy="([^"]*)"/) || [])[1];
    out.push({
      part: m[2],
      dx: num(dx),
      dy: num(dy),
      label: decode((body.match(/<title>([\s\S]*?)<\/title>/) || [])[1]).trim(),
      caption: decode((body.match(/<desc>([\s\S]*?)<\/desc>/) || [])[1]).trim(),
      ownTransform: /\btransform=/.test(attrs),
    });
  }
  return out;
}

/** True when a diagram SVG string has at least one exploded part. */
export function hasExplodedParts(svgHtml) {
  return /<g\b[^>]*\sdata-part="[^"]+"/i.test(String(svgHtml || ""));
}

function directChild(el, tag) {
  for (const c of el.children) if (c.tagName.toLowerCase() === tag) return c;
  return null;
}

function partsOf(fig) {
  return [...fig.querySelectorAll(".kc-diagram-plate svg [data-part]")];
}

function svgsOf(fig) {
  return [...fig.querySelectorAll(".kc-diagram-plate svg")].filter((svg) => svg.querySelector("[data-part]"));
}

function applyState(fig, exploded) {
  for (const g of partsOf(fig)) {
    const dx = num(g.getAttribute("data-dx"));
    const dy = num(g.getAttribute("data-dy"));
    g.style.transform = exploded || (!dx && !dy) ? "" : `translate(${-dx}px, ${-dy}px)`;
  }
  for (const svg of svgsOf(fig)) {
    svg.classList.toggle("kc-x-assembled", !exploded);
    svg.classList.toggle("kc-x-exploded", !!exploded);
  }
  fig.classList.toggle("is-exploded", !!exploded);
  const btn = fig.querySelector("button.kc-exploded-toggle");
  if (btn) {
    btn.textContent = exploded ? "Put back" : "Explode";
    btn.setAttribute("aria-label", exploded ? "Put the parts back together" : "Explode the diagram into its parts");
  }
}

function selectPart(fig, name) {
  let label = "";
  let caption = "";
  for (const g of partsOf(fig)) {
    const on = g.getAttribute("data-part") === name;
    g.classList.toggle("is-selected", on);
    g.setAttribute("aria-pressed", on ? "true" : "false");
    if (on && !label) {
      label = (directChild(g, "title")?.textContent || "").trim();
      caption = (directChild(g, "desc")?.textContent || "").trim();
    }
  }
  const out = fig.querySelector(".kc-exploded-caption");
  if (!out) return;
  out.replaceChildren();
  const strong = document.createElement("strong");
  strong.textContent = label || name;
  out.appendChild(strong);
  if (caption) out.appendChild(document.createTextNode(`: ${caption}`));
}

function setupFigure(fig) {
  const parts = partsOf(fig);
  if (!parts.length) return false;
  for (const g of parts) {
    const label = (directChild(g, "title")?.textContent || g.getAttribute("data-part") || "").trim();
    g.setAttribute("tabindex", "0");
    g.setAttribute("role", "button");
    g.setAttribute("aria-pressed", "false");
    g.setAttribute("aria-label", label);
  }
  let toolbar = fig.querySelector(":scope > .kc-diagram-toolbar");
  if (!toolbar) {
    toolbar = document.createElement("div");
    toolbar.className = "kc-diagram-toolbar";
    fig.querySelector(":scope > .kc-diagram-plate")?.insertAdjacentElement("afterend", toolbar);
  }
  if (!toolbar.querySelector("button.kc-exploded-toggle")) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "kc-exploded-toggle";
    toolbar.insertBefore(btn, toolbar.firstChild);
  }
  if (!fig.querySelector(".kc-exploded-caption")) {
    const cap = document.createElement("p");
    cap.className = "kc-exploded-caption";
    cap.setAttribute("aria-live", "polite");
    cap.textContent = "Select a part, or Tab to it and press Enter, to see what it does.";
    toolbar.insertAdjacentElement("afterend", cap);
  }
  // Start assembled without animating, then allow transitions.
  applyState(fig, false);
  requestAnimationFrame?.(() => requestAnimationFrame(() => fig.classList.add("kc-x-ready")));

  fig.addEventListener("click", (event) => {
    const btn = event.target.closest?.("button.kc-exploded-toggle");
    if (btn && fig.contains(btn)) {
      applyState(fig, !fig.classList.contains("is-exploded"));
      return;
    }
    const g = event.target.closest?.("[data-part]");
    if (g && fig.contains(g)) selectPart(fig, g.getAttribute("data-part"));
  });
  fig.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " " && event.key !== "Spacebar") return;
    const g = event.target.closest?.("[data-part]");
    if (!g || !fig.contains(g) || event.target !== g) return;
    event.preventDefault();
    selectPart(fig, g.getAttribute("data-part"));
  });
  return true;
}

/** Wire every not-yet-initialised exploded figure under `root`. Safe to call repeatedly. */
export function initExploded(root) {
  if (!root || typeof root.querySelectorAll !== "function" || typeof document === "undefined") return 0;
  const figs = [];
  if (typeof root.matches === "function" && root.matches("figure.kc-exploded")) figs.push(root);
  figs.push(...root.querySelectorAll("figure.kc-exploded"));
  let count = 0;
  for (const fig of figs) {
    if (fig.dataset.kcExplodedReady === "1") continue;
    if (!setupFigure(fig)) continue;
    fig.dataset.kcExplodedReady = "1";
    count += 1;
  }
  return count;
}

/** Strip interactive attributes from a cloned exploded SVG (used by the zoom lightbox). */
export function inertExplodedClone(svg) {
  if (!svg || typeof svg.querySelectorAll !== "function") return svg;
  for (const g of svg.querySelectorAll("[data-part]")) {
    g.removeAttribute("tabindex");
    g.removeAttribute("role");
    g.removeAttribute("aria-pressed");
  }
  return svg;
}
