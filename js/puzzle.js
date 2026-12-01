/**
 * Drag-and-drop practice puzzles (Security+-style PBQ drills) inside topic notes.
 *
 * A note embeds a fenced block:
 *
 *   :::puzzle
 *   { "title": "...", "mode": "slots" | "order" | "sort", ... }
 *   <svg viewBox="...">...</svg>      (optional, slots mode only; a second <svg> is the phone map)
 *   :::
 *
 * The JSON is parsed with JSON.parse (never evaluated), every string is
 * escaped on output, and the optional SVG goes through the same allow-list
 * sanitiser as :::diagram (passed in by notes.js). Rendering is a pure
 * string function so it runs in the node selftest; initPuzzles() wires up
 * the interaction in the browser. Nothing is persisted.
 *
 * Author spec: docs/puzzle-format.md
 */

export const PUZZLE_MODES = ["slots", "order", "sort"];
export const PUZZLE_LIMITS = { tiles: 40, slots: 30, buckets: 8, text: 160, prompt: 600, explain: 400, title: 120 };
export const TRAY = "__tray";

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function clean(v, max) {
  if (typeof v === "number" && Number.isFinite(v)) v = String(v);
  if (typeof v !== "string") return "";
  const s = v.replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function num(v) {
  return typeof v === "number" && Number.isFinite(v) ? v : (typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : NaN);
}

class PuzzleError extends Error {}
function fail(msg) { throw new PuzzleError(msg); }

function needId(v, what) {
  if (typeof v === "number" && Number.isInteger(v) && v >= 0) v = String(v);
  if (typeof v !== "string" || !ID_RE.test(v.trim())) fail(`${what} needs an "id" of letters, digits, _ . : or - (max 64).`);
  return v.trim();
}

function asIdList(v) {
  if (v === null || v === undefined || v === "") return [];
  const list = Array.isArray(v) ? v : [v];
  return list.map((x) => (typeof x === "number" ? String(x) : x)).filter((x) => typeof x === "string").map((x) => x.trim());
}

/** Split fence content into the JSON part and up to two raw <svg> drawings (wide, then optional narrow). */
export function splitPuzzleSource(raw) {
  const lines = String(raw || "").replace(/\r\n/g, "\n").split("\n");
  const at = lines.findIndex((ln) => /^\s*<svg\b/i.test(ln));
  if (at < 0) return { json: lines.join("\n"), svg: "", narrowSvg: "" };
  const svgs = [];
  const re = /<svg\b[\s\S]*?<\/svg>/gi;
  let m;
  const rest = lines.slice(at).join("\n");
  while ((m = re.exec(rest))) svgs.push(m[0].trim());
  return { json: lines.slice(0, at).join("\n"), svg: svgs[0] || "", narrowSvg: svgs[1] || "" };
}

function parseViewBox(svg, override) {
  const pick = (s) => {
    const parts = String(s || "").trim().split(/[\s,]+/).map(Number);
    return parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0 ? parts : null;
  };
  if (override) {
    const vb = Array.isArray(override) ? pick(override.join(" ")) : pick(override);
    if (vb) return vb;
  }
  const head = (String(svg || "").match(/<svg\b[^>]*>/i) || [""])[0];
  const vb = pick((head.match(/\bviewBox\s*=\s*["']([^"']+)["']/i) || [])[1]);
  if (vb) return vb;
  const w = Number((head.match(/\bwidth\s*=\s*["']?([\d.]+)/i) || [])[1]);
  const h = Number((head.match(/\bheight\s*=\s*["']?([\d.]+)/i) || [])[1]);
  return w > 0 && h > 0 ? [0, 0, w, h] : null;
}

/**
 * Parse and validate a puzzle fence. Returns { ok: true, puzzle } or { ok: false, error }.
 * Never throws.
 */
export function parsePuzzle(raw) {
  try {
    return { ok: true, puzzle: normalizePuzzle(raw) };
  } catch (err) {
    const msg = err instanceof PuzzleError ? err.message : "The puzzle could not be read.";
    return { ok: false, error: msg };
  }
}

function normalizePuzzle(raw) {
  const { json, svg: rawSvg, narrowSvg: rawNarrowSvg } = splitPuzzleSource(raw);
  if (!json.trim()) fail("The puzzle block is empty.");
  let data;
  try {
    data = JSON.parse(json);
  } catch (err) {
    fail(`The puzzle JSON is not valid (${clean(String(err && err.message || "syntax error"), 120)}).`);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) fail("The puzzle must be a JSON object.");
  const L = PUZZLE_LIMITS;
  const mode = typeof data.mode === "string" ? data.mode.trim().toLowerCase() : "";
  if (!PUZZLE_MODES.includes(mode)) fail(`"mode" must be one of: ${PUZZLE_MODES.join(", ")}.`);

  const tilesRaw = Array.isArray(data.tiles) ? data.tiles : null;
  if (!tilesRaw || tilesRaw.length < 2) fail('"tiles" must be a list of at least 2 tiles.');
  if (tilesRaw.length > L.tiles) fail(`At most ${L.tiles} tiles.`);
  const tiles = [];
  const tileIds = new Set();
  for (const t of tilesRaw) {
    const obj = typeof t === "string" ? { id: t, text: t } : t;
    if (!obj || typeof obj !== "object") fail("Each tile must be an object with id and text.");
    const id = needId(obj.id, "Each tile");
    if (tileIds.has(id)) fail(`Tile id "${id}" is used twice.`);
    const text = clean(obj.text ?? obj.label, L.text);
    if (!text) fail(`Tile "${id}" needs "text".`);
    tileIds.add(id);
    tiles.push({ id, text });
  }

  const puzzle = {
    id: typeof data.id === "string" && ID_RE.test(data.id.trim()) ? data.id.trim() : "",
    title: clean(data.title, L.title),
    prompt: clean(data.prompt, L.prompt),
    debrief: clean(data.debrief, L.prompt),
    mode,
    tiles,
    slots: [],
    buckets: [],
    answer: null,
    explain: {},
    svg: "",
    viewBox: null,
    narrow: null,
    shuffle: data.shuffle !== false,
  };

  const ownIds = new Set(tileIds);
  const claim = (id, what) => {
    if (ownIds.has(id)) fail(`${what} id "${id}" clashes with another id.`);
    ownIds.add(id);
  };

  if (mode === "slots") {
    const slotsRaw = Array.isArray(data.slots) ? data.slots : null;
    if (!slotsRaw || !slotsRaw.length) fail('Slots mode needs a "slots" list.');
    if (slotsRaw.length > L.slots) fail(`At most ${L.slots} slots.`);
    const svgSrc = rawSvg || (typeof data.svg === "string" ? data.svg.trim() : "");
    if (svgSrc) {
      if (!/^<svg\b[\s\S]*<\/svg>$/i.test(svgSrc)) fail("The background must be a single <svg>…</svg> element.");
      puzzle.svg = svgSrc;
      puzzle.viewBox = parseViewBox(svgSrc, data.viewBox);
      if (!puzzle.viewBox) fail('The background SVG needs a viewBox (or give "viewBox": "0 0 W H").');
    }
    for (const s of slotsRaw) {
      if (!s || typeof s !== "object") fail("Each slot must be an object.");
      const id = needId(s.id, "Each slot");
      claim(id, "Slot");
      const slot = { id, label: clean(s.label, L.text) };
      if (puzzle.svg) {
        const [x, y, w, h] = [num(s.x), num(s.y), num(s.w), num(s.h)];
        if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) fail(`Slot "${id}" needs numeric x, y, w and h (in the SVG's viewBox units).`);
        Object.assign(slot, { x, y, w, h });
      } else if (!slot.label) {
        fail(`Slot "${id}" needs a "label" when there is no background SVG.`);
      }
      puzzle.slots.push(slot);
    }
    const ans = data.answer;
    if (!ans || typeof ans !== "object" || Array.isArray(ans)) fail('"answer" must map each slot id to a tile id (or a list of accepted tile ids).');
    puzzle.answer = {};
    for (const slot of puzzle.slots) {
      const list = asIdList(ans[slot.id]);
      if (!list.length) fail(`"answer" has no tile for slot "${slot.id}".`);
      for (const tid of list) if (!tileIds.has(tid)) fail(`"answer" for slot "${slot.id}" names unknown tile "${tid}".`);
      puzzle.answer[slot.id] = list;
    }
    for (const key of Object.keys(ans)) if (!puzzle.answer[key]) fail(`"answer" names unknown slot "${clean(key, 40)}".`);

    const narrowObj = data.narrow && typeof data.narrow === "object" && !Array.isArray(data.narrow) ? data.narrow : null;
    const narrowSvgSrc = rawNarrowSvg || (narrowObj && typeof narrowObj.svg === "string" ? narrowObj.svg.trim() : "");
    if (narrowObj || narrowSvgSrc) {
      if (!puzzle.svg) fail("A narrow map needs a wide background SVG as well.");
      if (!narrowSvgSrc) fail("A narrow map needs a second <svg> line (or \"narrow.svg\").");
      if (!/^<svg\b[\s\S]*<\/svg>$/i.test(narrowSvgSrc)) fail("The narrow background must be a single <svg>…</svg> element.");
      const nSlotsRaw = Array.isArray(narrowObj?.slots) ? narrowObj.slots : null;
      if (!nSlotsRaw || !nSlotsRaw.length) fail('A narrow map needs "narrow.slots" with x, y, w and h for every slot.');
      const nVb = parseViewBox(narrowSvgSrc, narrowObj?.viewBox);
      if (!nVb) fail('The narrow SVG needs a viewBox (or give "narrow.viewBox").');
      const nById = new Map();
      for (const ns of nSlotsRaw) {
        if (!ns || typeof ns !== "object") fail("Each narrow slot must be an object.");
        const id = needId(ns.id, "Each narrow slot");
        if (!puzzle.slots.some((w) => w.id === id)) fail(`narrow.slots names unknown slot "${id}".`);
        if (nById.has(id)) fail(`narrow.slots lists "${id}" twice.`);
        const [x, y, w, h] = [num(ns.x), num(ns.y), num(ns.w), num(ns.h)];
        if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) fail(`Narrow slot "${id}" needs numeric x, y, w and h (in the narrow SVG's viewBox units).`);
        nById.set(id, { id, x, y, w, h });
      }
      for (const slot of puzzle.slots) {
        if (!nById.has(slot.id)) fail(`narrow.slots is missing slot "${slot.id}".`);
      }
      puzzle.narrow = { svg: narrowSvgSrc, viewBox: nVb, slots: puzzle.slots.map((slot) => ({ ...nById.get(slot.id), label: slot.label })) };
    }
  } else if (mode === "order") {
    const list = asIdList(data.answer);
    if (!Array.isArray(data.answer) || list.length < 2) fail('Order mode needs "answer": a list of tile ids in the right order.');
    const seen = new Set();
    for (const tid of list) {
      if (!tileIds.has(tid)) fail(`"answer" names unknown tile "${tid}".`);
      if (seen.has(tid)) fail(`"answer" lists tile "${tid}" twice.`);
      seen.add(tid);
    }
    puzzle.answer = list;
    const labels = Array.isArray(data.positions) ? data.positions : [];
    puzzle.slots = list.map((_, i) => ({ id: `@${i + 1}`, label: clean(labels[i], L.text) || `Step ${i + 1}` }));
  } else {
    const bRaw = Array.isArray(data.buckets) ? data.buckets : null;
    if (!bRaw || bRaw.length < 2) fail('Sort mode needs "buckets": at least 2 of {"id", "label"}.');
    if (bRaw.length > L.buckets) fail(`At most ${L.buckets} buckets.`);
    for (const b of bRaw) {
      if (!b || typeof b !== "object") fail("Each bucket must be an object.");
      const id = needId(b.id, "Each bucket");
      claim(id, "Bucket");
      const label = clean(b.label, L.text);
      if (!label) fail(`Bucket "${id}" needs a "label".`);
      puzzle.buckets.push({ id, label });
    }
    const ans = data.answer;
    if (!ans || typeof ans !== "object" || Array.isArray(ans)) fail('"answer" must map each bucket id to a list of tile ids.');
    puzzle.answer = {};
    const placed = new Map();
    for (const key of Object.keys(ans)) {
      if (!puzzle.buckets.some((b) => b.id === key)) fail(`"answer" names unknown bucket "${clean(key, 40)}".`);
      for (const tid of asIdList(ans[key])) {
        if (!tileIds.has(tid)) fail(`"answer" for bucket "${key}" names unknown tile "${tid}".`);
        if (placed.has(tid)) fail(`Tile "${tid}" is in two buckets.`);
        placed.set(tid, key);
        puzzle.answer[tid] = key;
      }
    }
    if (!placed.size) fail('"answer" puts no tiles in any bucket.');
  }

  if (data.explain && typeof data.explain === "object" && !Array.isArray(data.explain)) {
    for (const [k, v] of Object.entries(data.explain)) {
      const text = clean(v, L.explain);
      if (text && ownIds.has(k)) puzzle.explain[k] = text;
    }
  }
  return puzzle;
}

/** Tiles that are not part of any answer. */
export function puzzleDistractors(puzzle) {
  const used = new Set();
  if (puzzle.mode === "slots") for (const list of Object.values(puzzle.answer)) list.forEach((t) => used.add(t));
  else if (puzzle.mode === "order") puzzle.answer.forEach((t) => used.add(t));
  else Object.keys(puzzle.answer).forEach((t) => used.add(t));
  return puzzle.tiles.filter((t) => !used.has(t.id)).map((t) => t.id);
}

/** Drop zones: slot / position ids (one tile each) or bucket ids (many tiles). */
export function puzzleZones(puzzle) {
  if (puzzle.mode === "sort") return puzzle.buckets.map((b) => ({ id: b.id, label: b.label, single: false }));
  return puzzle.slots.map((s) => ({ id: s.id, label: s.label, single: true }));
}

/** The placement that solves the puzzle: { tileId: zoneId }. */
export function solvedPlacement(puzzle) {
  const out = {};
  for (const t of puzzle.tiles) out[t.id] = TRAY;
  if (puzzle.mode === "slots") {
    const taken = new Set();
    for (const slot of puzzle.slots) {
      const tid = puzzle.answer[slot.id].find((t) => !taken.has(t)) || puzzle.answer[slot.id][0];
      taken.add(tid);
      out[tid] = slot.id;
    }
  } else if (puzzle.mode === "order") {
    puzzle.answer.forEach((tid, i) => { out[tid] = `@${i + 1}`; });
  } else {
    Object.assign(out, puzzle.answer);
  }
  return out;
}

function tileText(puzzle, id) {
  return puzzle.tiles.find((t) => t.id === id)?.text || "";
}

/**
 * Grade a placement ({ tileId: zoneId }, unknown / missing = tray).
 * Returns { score, total, solved, items: [{ key, label, correct, got, expected, explain }] }.
 */
export function gradePuzzle(puzzle, placement = {}) {
  const where = (tid) => (placement && typeof placement[tid] === "string" ? placement[tid] : TRAY);
  const items = [];
  if (puzzle.mode === "slots" || puzzle.mode === "order") {
    puzzle.slots.forEach((slot, i) => {
      const got = puzzle.tiles.map((t) => t.id).find((tid) => where(tid) === slot.id) || "";
      const accepted = puzzle.mode === "slots" ? puzzle.answer[slot.id] : [puzzle.answer[i]];
      const correct = Boolean(got) && accepted.includes(got);
      const explain = puzzle.explain[slot.id] || puzzle.explain[accepted[0]] || "";
      items.push({
        key: slot.id,
        label: puzzle.mode === "order" ? `Step ${i + 1}` : (slot.label || `Slot ${i + 1}`),
        number: i + 1,
        correct,
        got,
        gotText: tileText(puzzle, got),
        expected: accepted[0],
        expectedText: tileText(puzzle, accepted[0]),
        explain,
      });
    });
    const score = items.filter((it) => it.correct).length;
    return { score, total: items.length, solved: score === items.length, items, stray: [] };
  }
  const stray = [];
  for (const t of puzzle.tiles) {
    const bucket = puzzle.answer[t.id];
    const at = where(t.id);
    if (!bucket) {
      if (at !== TRAY) stray.push(t.id);
      continue;
    }
    const bLabel = (id) => puzzle.buckets.find((b) => b.id === id)?.label || "";
    items.push({
      key: t.id,
      label: t.text,
      correct: at === bucket,
      got: at === TRAY ? "" : at,
      gotText: at === TRAY ? "" : bLabel(at),
      expected: bucket,
      expectedText: bLabel(bucket),
      explain: puzzle.explain[t.id] || puzzle.explain[bucket] || "",
    });
  }
  for (const tid of stray) {
    items.push({
      key: tid, label: tileText(puzzle, tid), correct: false, stray: true,
      got: where(tid), gotText: puzzle.buckets.find((b) => b.id === where(tid))?.label || "",
      expected: "", expectedText: "", explain: puzzle.explain[tid] || "",
    });
  }
  const score = items.filter((it) => it.correct).length;
  const total = items.filter((it) => !it.stray).length;
  return { score, total, solved: score === total && !stray.length, items, stray };
}

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619) >>> 0;
  return h >>> 0;
}

/** Deterministic tray order (so render is stable), never already in the answer order. */
export function trayOrder(puzzle) {
  const ids = puzzle.tiles.map((t) => t.id);
  if (!puzzle.shuffle) return ids;
  let seed = hash(ids.join("|") + puzzle.title) || 1;
  const rnd = () => {
    seed ^= seed << 13; seed >>>= 0;
    seed ^= seed >> 17;
    seed ^= seed << 5; seed >>>= 0;
    return seed / 4294967296;
  };
  const out = ids.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  const target = puzzle.mode === "order" ? puzzle.answer : puzzle.tiles.map((t) => t.id);
  if (out.slice(0, target.length).join("|") === target.join("|")) out.push(out.shift());
  return out;
}

function pct(v, start, size) {
  return `${(((v - start) / size) * 100).toFixed(3)}%`;
}

export function puzzleErrorHtml(message) {
  return `<div class="kc-puzzle-error" role="note"><strong>Puzzle could not be shown.</strong> ${esc(message)}</div>`;
}

function tileLabelHtml(text) {
  return esc(text).replace(/\//g, "/<wbr>");
}

function tileButtonHtml(tile, extra = "") {
  return `<button type="button" class="kc-puzzle-tile${extra}" data-tile="${esc(tile.id)}" aria-pressed="false">${tileLabelHtml(tile.text)}</button>`;
}

function emptyTargetHtml(zone, number) {
  const name = zone.label ? `${number ? `${number}. ` : ""}${zone.label}` : `Slot ${number}`;
  const aria = zone.single ? `${name}: empty. Place the selected tile here.` : `Place the selected tile in ${zone.label}.`;
  return `<button type="button" class="kc-puzzle-target" data-target="${esc(zone.id)}" aria-label="${esc(aria)}"><span aria-hidden="true">${zone.single ? "Drop here" : "+ Place here"}</span></button>`;
}

/** A conservative fallback when no DOM sanitiser is available (node): refuse anything active. */
function nodeSafeSvg(svg) {
  const s = String(svg || "");
  if (/<\s*(script|foreignobject|iframe|object|embed|style)\b|\bon[a-z]+\s*=|javascript:|data:/i.test(s)) return "";
  return /^<svg\b/i.test(s.trim()) ? s.trim() : "";
}

/**
 * HTML for a parsed puzzle. `sanitizeSvg` should be the :::diagram sanitiser.
 * Tiles start in the tray; initPuzzles() takes over in the browser.
 */
export function renderPuzzleHtml(puzzle, opts = {}) {
  const sanitize = typeof opts.sanitizeSvg === "function" ? opts.sanitizeSvg : nodeSafeSvg;
  const zones = puzzleZones(puzzle);
  const byId = new Map(puzzle.tiles.map((t) => [t.id, t]));
  const tray = trayOrder(puzzle).map((id) => tileButtonHtml(byId.get(id))).join("");
  const stampSvg = (svg, cls) => svg.replace(/^<svg\b/i, `<svg class="${cls}" aria-hidden="true" focusable="false"`);
  let svgHtml = puzzle.svg ? sanitize(puzzle.svg) : "";
  let narrowSvgHtml = puzzle.narrow?.svg ? sanitize(puzzle.narrow.svg) : "";
  if (typeof DOMParser === "undefined") {
    if (svgHtml) svgHtml = nodeSafeSvg(svgHtml);
    if (narrowSvgHtml) narrowSvgHtml = nodeSafeSvg(narrowSvgHtml);
  }
  if (svgHtml) svgHtml = stampSvg(svgHtml, "kc-puzzle-wide");
  if (narrowSvgHtml) narrowSvgHtml = stampSvg(narrowSvgHtml, "kc-puzzle-narrow");
  const hasMap = puzzle.mode === "slots" && Boolean(svgHtml) && Boolean(puzzle.viewBox);
  const hasNarrow = hasMap && Boolean(narrowSvgHtml) && Boolean(puzzle.narrow?.viewBox) && Array.isArray(puzzle.narrow?.slots);
  const help = puzzle.mode === "order"
    ? "Drag the tiles into the right order, or tap a tile and then tap a step. Keyboard: Tab to a tile, press Enter, then Tab to a step and press Enter."
    : puzzle.mode === "sort"
      ? "Drag each tile into a group, or tap a tile and then tap a group. Keyboard: Tab to a tile, press Enter, then Tab to a group and press Enter."
      : "Drag each tile onto a position, or tap a tile and then tap a position. Keyboard: Tab to a tile, press Enter, then Tab to a position and press Enter.";

  const mapHtml = (svg, viewBox, slots, kind) => {
    const [vx, vy, vw, vh] = viewBox;
    const anchors = slots.map((slot, i) => `<div class="kc-puzzle-anchor" style="left:${pct(slot.x, vx, vw)};top:${pct(slot.y, vy, vh)};width:${(slot.w / vw * 100).toFixed(3)}%;height:${(slot.h / vh * 100).toFixed(3)}%"><span class="kc-puzzle-num" aria-hidden="true">${i + 1}</span><div class="kc-puzzle-zone kc-puzzle-anchor-zone" data-drop="${esc(slot.id)}" role="group" aria-label="${esc(`${i + 1}. ${slot.label || `Position ${i + 1}`}`)}">${emptyTargetHtml({ id: slot.id, label: slot.label, single: true }, i + 1)}</div></div>`).join("");
    return `<div class="kc-puzzle-map kc-puzzle-map-${kind}" style="aspect-ratio:${vw} / ${vh}">${svg}${anchors}</div>`;
  };

  let board = "";
  if (puzzle.mode === "sort") {
    board = `<div class="kc-puzzle-buckets">${zones.map((z) => `<section class="kc-puzzle-bucket"><div class="kc-puzzle-bucket-label">${esc(z.label)}</div><div class="kc-puzzle-zone kc-puzzle-bucket-body" data-drop="${esc(z.id)}" role="group" aria-label="${esc(z.label)}">${emptyTargetHtml(z, 0)}</div></section>`).join("")}</div>`;
  } else {
    const list = `<ol class="kc-puzzle-slotlist">${zones.map((z, i) => `<li class="kc-puzzle-row"><span class="kc-puzzle-num" aria-hidden="true">${i + 1}</span>${puzzle.mode === "order" ? "" : `<span class="kc-puzzle-row-label">${esc(z.label || `Position ${i + 1}`)}</span>`}<div class="kc-puzzle-zone kc-puzzle-row-zone" data-drop="${esc(z.id)}" role="group" aria-label="${esc(`${i + 1}. ${z.label || `Position ${i + 1}`}`)}">${emptyTargetHtml(z, i + 1)}</div></li>`).join("")}</ol>`;
    if (hasMap) {
      const wide = mapHtml(svgHtml, puzzle.viewBox, puzzle.slots, "wide");
      const narrow = hasNarrow ? mapHtml(narrowSvgHtml, puzzle.narrow.viewBox, puzzle.narrow.slots, "narrow") : "";
      board = `<div class="kc-puzzle-board kc-puzzle-has-map${hasNarrow ? " kc-puzzle-has-narrow" : ""}">${wide}${narrow}${list}</div>`;
    } else {
      board = `<div class="kc-puzzle-board">${list}</div>`;
    }
  }

  const state = {
    mode: puzzle.mode,
    tiles: puzzle.tiles,
    slots: puzzle.slots.map(({ id, label }) => ({ id, label })),
    buckets: puzzle.buckets,
    answer: puzzle.answer,
    explain: puzzle.explain,
    debrief: puzzle.debrief,
    title: puzzle.title,
    shuffle: puzzle.shuffle,
  };
  const title = puzzle.title ? `<span class="kc-puzzle-title">${esc(puzzle.title)}</span>` : "";
  const prompt = puzzle.prompt ? `<p class="kc-puzzle-prompt">${esc(puzzle.prompt)}</p>` : "";
  return `<figure class="kc-puzzle kc-puzzle-mode-${puzzle.mode}" data-kc-puzzle="${esc(JSON.stringify(state))}">`
    + `<figcaption class="kc-puzzle-head"><span class="kc-puzzle-kicker">Practice puzzle</span>${title}</figcaption>`
    + prompt
    + `<p class="kc-puzzle-help">${esc(help)}</p>`
    + board
    + `<div class="kc-puzzle-tray-wrap"><div class="kc-puzzle-tray-label">Tiles</div><div class="kc-puzzle-zone kc-puzzle-tray" data-drop="${TRAY}" role="group" aria-label="Unplaced tiles">${tray}</div></div>`
    + `<div class="kc-puzzle-actions"><button type="button" class="kc-puzzle-btn kc-puzzle-check" data-pz-act="check">Check</button><button type="button" class="kc-puzzle-btn" data-pz-act="reset">Reset</button><button type="button" class="kc-puzzle-btn" data-pz-act="answer">Show answer</button></div>`
    + `<p class="kc-puzzle-status" role="status" aria-live="polite"></p>`
    + `<ol class="kc-puzzle-feedback" hidden></ol>`
    + `</figure>`;
}

/** Fence body → HTML (a puzzle, or a small error box). Never throws. */
export function renderPuzzleBlock(raw, opts = {}) {
  const parsed = parsePuzzle(raw);
  if (!parsed.ok) return puzzleErrorHtml(parsed.error);
  try {
    return renderPuzzleHtml(parsed.puzzle, opts);
  } catch {
    return puzzleErrorHtml("The puzzle could not be drawn.");
  }
}

/* ------------------------------------------------------------------ */
/* Browser interaction                                                 */
/* ------------------------------------------------------------------ */

const DRAG_THRESHOLD = 6;

/** Wire every not-yet-initialised puzzle under `root`. Safe to call repeatedly. */
export function initPuzzles(root) {
  if (!root || typeof root.querySelectorAll !== "function" || typeof document === "undefined") return 0;
  const figs = [];
  if (typeof root.matches === "function" && root.matches("figure.kc-puzzle")) figs.push(root);
  figs.push(...root.querySelectorAll("figure.kc-puzzle"));
  let count = 0;
  for (const fig of figs) {
    if (fig.dataset.kcPuzzleReady === "1") continue;
    let data;
    try {
      data = JSON.parse(fig.dataset.kcPuzzle || "");
    } catch {
      continue;
    }
    if (!data || !PUZZLE_MODES.includes(data.mode) || !Array.isArray(data.tiles)) continue;
    fig.dataset.kcPuzzleReady = "1";
    setupPuzzle(fig, data);
    count += 1;
  }
  return count;
}

function setupPuzzle(fig, data) {
  const puzzle = data;
  const zones = puzzleZones(puzzle);
  const zoneById = new Map(zones.map((z) => [z.id, z]));
  const tileById = new Map(puzzle.tiles.map((t) => [t.id, t]));
  const order = trayOrder(puzzle);
  const status = fig.querySelector(".kc-puzzle-status");
  const feedback = fig.querySelector(".kc-puzzle-feedback");
  const st = { place: {}, selected: "", marks: null };
  const resetPlace = () => { st.place = {}; for (const t of puzzle.tiles) st.place[t.id] = TRAY; };
  resetPlace();

  const zoneLabel = (id) => {
    if (id === TRAY) return "the tiles tray";
    const z = zoneById.get(id);
    const i = zones.indexOf(z) + 1;
    if (!z) return id;
    return puzzle.mode === "sort" ? z.label : `${i}. ${z.label || `Position ${i}`}`;
  };
  const say = (msg) => { if (status) status.textContent = msg; };
  const occupant = (zid) => order.find((tid) => st.place[tid] === zid) || "";

  function markFor(tid) {
    if (!st.marks) return "";
    if (st.place[tid] === TRAY) return "";
    if (puzzle.mode === "sort") {
      const it = st.marks.items.find((x) => x.key === tid);
      return it ? (it.correct ? "right" : "wrong") : "";
    }
    const it = st.marks.items.find((x) => x.key === st.place[tid]);
    return it ? (it.correct ? "right" : "wrong") : "";
  }

  function render(focusTile = "", focusZone = "") {
    fig.classList.toggle("is-picking", Boolean(st.selected));
    for (const el of fig.querySelectorAll("[data-drop]")) {
      const zid = el.dataset.drop;
      const zone = zoneById.get(zid);
      const parts = [];
      const inZone = order.filter((tid) => st.place[tid] === zid);
      for (const tid of inZone) {
        const t = tileById.get(tid);
        const mark = markFor(tid);
        const cls = `${tid === st.selected ? " is-selected" : ""}${mark ? ` is-${mark}` : ""}${zid !== TRAY ? " is-placed" : ""}`;
        let html = tileButtonHtml(t, cls).replace('aria-pressed="false"', `aria-pressed="${tid === st.selected}"`);
        if (mark) html = html.replace("</button>", `<span class="kc-puzzle-sr"> (${mark === "right" ? "correct" : "incorrect"})</span></button>`);
        parts.push(html);
      }
      if (zone && (!zone.single || !inZone.length)) {
        const num = zones.indexOf(zone) + 1;
        parts.push(emptyTargetHtml(zone, zone.single ? num : 0));
      }
      if (zid === TRAY) {
        if (!inZone.length) parts.push('<span class="kc-puzzle-tray-empty">All tiles placed.</span>');
        if (st.selected && st.place[st.selected] !== TRAY) {
          parts.push('<button type="button" class="kc-puzzle-target kc-puzzle-return" data-target="__tray">Return to tray</button>');
        }
      }
      el.innerHTML = parts.join("");
      if (zone && zone.single) el.parentElement?.classList.toggle("is-filled", inZone.length > 0);
    }
    const isVisible = (n) => n && n.getClientRects().length > 0;
    let target = null;
    if (focusTile) target = [...fig.querySelectorAll(".kc-puzzle-tile")].find((n) => n.dataset.tile === focusTile && isVisible(n));
    if (!target && focusZone) target = [...fig.querySelectorAll("[data-drop]")].filter((n) => n.dataset.drop === focusZone && isVisible(n)).map((n) => n.querySelector("button")).find(Boolean);
    if (target) target.focus({ preventScroll: false });
  }

  function clearMarks() {
    if (!st.marks) return;
    st.marks = null;
    if (feedback) { feedback.hidden = true; feedback.innerHTML = ""; }
    fig.classList.remove("is-checked", "is-solved");
  }

  function move(tid, zid) {
    if (!tileById.has(tid) || (zid !== TRAY && !zoneById.has(zid))) return;
    const from = st.place[tid];
    if (from === zid) { st.selected = ""; render(tid); return; }
    clearMarks();
    const zone = zoneById.get(zid);
    if (zone && zone.single) {
      const other = occupant(zid);
      if (other && other !== tid) {
        const fromZone = zoneById.get(from);
        st.place[other] = fromZone && fromZone.single ? from : TRAY;
      }
    }
    st.place[tid] = zid;
    st.selected = "";
    render(tid);
    say(`${tileById.get(tid).text} placed in ${zoneLabel(zid)}.`);
  }

  function select(tid) {
    st.selected = st.selected === tid ? "" : tid;
    render(tid);
    if (st.selected) say(`${tileById.get(tid).text} selected. Now choose where it goes.`);
    else say("Selection cleared.");
  }

  function check() {
    st.selected = "";
    st.marks = gradePuzzle(puzzle, st.place);
    showFeedback(false);
    render();
  }

  function showFeedback(revealed) {
    const g = st.marks;
    fig.classList.add("is-checked");
    fig.classList.toggle("is-solved", g.solved);
    const unplaced = puzzle.mode === "sort"
      ? order.filter((tid) => st.place[tid] === TRAY && puzzle.answer[tid]).length
      : g.items.filter((it) => !it.got).length;
    let msg = revealed ? "Answer shown." : `${g.score} of ${g.total} correct.`;
    if (!revealed && g.solved) msg += " All correct, well done.";
    if (!revealed && g.stray.length) msg += ` ${g.stray.length} tile${g.stray.length > 1 ? "s don't" : " doesn't"} belong in any group.`;
    if (!revealed && unplaced) msg += ` ${unplaced} still to ${puzzle.mode === "sort" ? "place" : "fill"}.`;
    say(msg);
    if (!feedback) return;
    // Unfilled positions / unplaced tiles are left out until the answer is shown, so Check doesn't give them away.
    const rows = g.items.filter((it) => revealed || it.got).map((it) => {
      const icon = it.correct ? "✓" : "✗";
      let head;
      if (puzzle.mode === "sort") {
        head = it.stray
          ? `${esc(it.label)}: doesn't belong in ${esc(it.gotText)}.`
          : it.correct ? `${esc(it.label)} → ${esc(it.expectedText)}` : `${esc(it.label)}: ${it.got ? `not ${esc(it.gotText)}` : "not placed"}${revealed ? `, it's ${esc(it.expectedText)}` : ""}.`;
      } else {
        const pos = puzzle.mode === "order" ? `Step ${it.number}` : `${it.number}. ${esc(it.label)}`;
        head = it.correct ? `${pos}: ${esc(it.gotText)}` : `${pos}: ${it.got ? `${esc(it.gotText)} is not right here` : "empty"}${revealed ? `, it's ${esc(it.expectedText)}` : ""}.`;
      }
      const why = it.explain ? `<span class="kc-puzzle-why">${esc(it.explain)}</span>` : "";
      return `<li class="${it.correct ? "is-right" : "is-wrong"}"><span class="kc-puzzle-mark" aria-label="${it.correct ? "Correct" : "Incorrect"}">${icon}</span><span class="kc-puzzle-fb"><span class="kc-puzzle-fb-head">${head}</span>${why}</span></li>`;
    });
    if ((g.solved || revealed) && puzzle.debrief) rows.push(`<li class="kc-puzzle-debrief"><span>${esc(puzzle.debrief)}</span></li>`);
    feedback.innerHTML = rows.join("");
    feedback.hidden = rows.length === 0;
  }

  function showAnswer() {
    st.selected = "";
    st.place = solvedPlacement(puzzle);
    st.marks = gradePuzzle(puzzle, st.place);
    showFeedback(true);
    render();
  }

  function reset() {
    st.selected = "";
    clearMarks();
    resetPlace();
    render();
    say("Puzzle reset.");
    fig.querySelector(".kc-puzzle-tray .kc-puzzle-tile")?.focus();
  }

  let suppressClick = 0;
  let suppressTile = "";
  fig.addEventListener("click", (e) => {
    // The synthetic click that follows a drag lands on the dragged tile (pointer capture): ignore it.
    if (Date.now() < suppressClick && suppressTile && e.target.closest?.(".kc-puzzle-tile")?.dataset.tile === suppressTile) {
      suppressClick = 0;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const act = e.target.closest?.("[data-pz-act]");
    if (act && fig.contains(act)) {
      e.preventDefault();
      if (act.dataset.pzAct === "check") check();
      else if (act.dataset.pzAct === "reset") reset();
      else if (act.dataset.pzAct === "answer") showAnswer();
      return;
    }
    const tileEl = e.target.closest?.(".kc-puzzle-tile");
    if (tileEl && fig.contains(tileEl)) {
      e.preventDefault();
      const tid = tileEl.dataset.tile;
      const at = st.place[tid];
      if (st.selected && st.selected !== tid && at !== TRAY && st.place[st.selected] !== at) {
        // Selected tile onto an occupied slot (swap) or into a bucket.
        move(st.selected, at);
      } else {
        select(tid);
      }
      return;
    }
    const tgt = e.target.closest?.(".kc-puzzle-target");
    if (tgt && fig.contains(tgt)) {
      e.preventDefault();
      if (st.selected) move(st.selected, tgt.dataset.target);
      else say("Choose a tile first.");
    }
  });

  fig.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && st.selected) {
      e.preventDefault();
      e.stopPropagation();
      const tid = st.selected;
      st.selected = "";
      render(tid);
      say("Selection cleared.");
      return;
    }
    const tileEl = e.target.closest?.(".kc-puzzle-tile");
    if (tileEl && (e.key === "Delete" || e.key === "Backspace") && st.place[tileEl.dataset.tile] !== TRAY) {
      e.preventDefault();
      move(tileEl.dataset.tile, TRAY);
    }
  });

  // Pointer drag (mouse, pen and touch). A press without movement falls through to click.
  let drag = null;
  const dropZoneAt = (x, y) => {
    const hit = document.elementFromPoint(x, y);
    const zoneEl = hit?.closest?.("[data-drop]");
    if (zoneEl && fig.contains(zoneEl)) return zoneEl;
    const anchor = hit?.closest?.(".kc-puzzle-anchor, .kc-puzzle-row, .kc-puzzle-bucket, .kc-puzzle-tray-wrap");
    if (anchor && fig.contains(anchor)) return anchor.querySelector("[data-drop]");
    return null;
  };
  const clearHover = () => fig.querySelectorAll(".is-drop-hover").forEach((n) => n.classList.remove("is-drop-hover"));
  // Edge auto-scroll while dragging, so a tile can reach a target that is off-screen.
  const scrollHost = () => {
    for (let el = fig.parentElement; el && el !== document.body; el = el.parentElement) {
      const oy = getComputedStyle(el).overflowY;
      if ((oy === "auto" || oy === "scroll") && el.scrollHeight > el.clientHeight + 1) return el;
    }
    return null;
  };
  const autoScroll = () => {
    if (!drag || !drag.active) return;
    const host = drag.host;
    const top = host ? host.getBoundingClientRect().top : 0;
    const bottom = host ? host.getBoundingClientRect().bottom : window.innerHeight;
    const edge = 48;
    let dy = 0;
    if (drag.cy < top + edge) dy = -Math.ceil((top + edge - drag.cy) / 4);
    else if (drag.cy > bottom - edge) dy = Math.ceil((drag.cy - (bottom - edge)) / 4);
    if (dy) {
      if (host) host.scrollTop += dy; else window.scrollBy(0, dy);
      clearHover();
      dropZoneAt(drag.cx, drag.cy)?.classList.add("is-drop-hover");
    }
    drag.raf = requestAnimationFrame(autoScroll);
  };
  const endDrag = () => {
    if (!drag) return;
    if (drag.raf) cancelAnimationFrame(drag.raf);
    drag.ghost?.remove();
    drag.src?.classList.remove("is-drag-source");
    clearHover();
    fig.classList.remove("is-dragging");
    drag = null;
  };

  fig.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const tileEl = e.target.closest?.(".kc-puzzle-tile");
    if (!tileEl || !fig.contains(tileEl)) return;
    drag = { id: e.pointerId, tid: tileEl.dataset.tile, x: e.clientX, y: e.clientY, src: tileEl, active: false, ghost: null, host: null, raf: 0, cx: e.clientX, cy: e.clientY };
    if (e.pointerType === "mouse") e.preventDefault();
  });
  fig.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.active) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < DRAG_THRESHOLD) return;
      drag.active = true;
      try { drag.src.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      const g = document.createElement("div");
      g.className = "kc-puzzle-ghost";
      g.textContent = tileById.get(drag.tid)?.text || "";
      g.setAttribute("aria-hidden", "true");
      document.body.appendChild(g);
      drag.ghost = g;
      drag.src.classList.add("is-drag-source");
      fig.classList.add("is-dragging");
      drag.host = scrollHost();
      drag.raf = requestAnimationFrame(autoScroll);
    }
    drag.cx = e.clientX;
    drag.cy = e.clientY;
    e.preventDefault();
    drag.ghost.style.left = `${e.clientX}px`;
    drag.ghost.style.top = `${e.clientY}px`;
    clearHover();
    dropZoneAt(e.clientX, e.clientY)?.classList.add("is-drop-hover");
  });
  const finish = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { active, tid } = drag;
    if (active) {
      const zoneEl = e.type === "pointerup" ? dropZoneAt(e.clientX, e.clientY) : null;
      endDrag();
      suppressClick = Date.now() + 350;
      suppressTile = tid;
      if (zoneEl) move(tid, zoneEl.dataset.drop);
      else render();
    } else {
      endDrag();
    }
  };
  fig.addEventListener("pointerup", finish);
  fig.addEventListener("pointercancel", finish);
  fig.addEventListener("lostpointercapture", (e) => { if (drag && drag.active && e.pointerId === drag.id) { endDrag(); render(); } });

  render();
}
