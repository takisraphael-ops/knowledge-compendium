export function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));
}

/**
 * Escape a title and wrap each case-insensitive match of `query` in <mark>.
 * The raw title is split first and each piece escaped afterwards, so a query
 * can never land inside an entity such as `&amp;`, and queries containing
 * `&`, `<` or `"` still match.
 */
export function highlightTitle(title, query) {
  const text = String(title ?? "");
  const q = String(query ?? "");
  if (q.length < 2) return escapeHtml(text);
  const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "ig");
  let out = "";
  let last = 0;
  for (const m of text.matchAll(re)) {
    out += escapeHtml(text.slice(last, m.index)) + `<mark>${escapeHtml(m[0])}</mark>`;
    last = m.index + m[0].length;
  }
  return out + escapeHtml(text.slice(last));
}

/** Escape a definition, then turn **bold** into <strong>. Leaves *** masks alone. */
export function formatInlineBold(s) {
  return escapeHtml(s).replace(/(?<!\*)\*\*(?!\*)([^*]+?)\*\*(?!\*)/g, "<strong>$1</strong>");
}

export const SITE = "https://takisraphael-ops.github.io/knowledge-compendium";

let termLinker = null;

/** Optional lookup: term string -> node id, used when rendering Term: definition runs. */
export function setTermLinker(fn) {
  termLinker = typeof fn === "function" ? fn : null;
}


function mapTextOutsideProtectedTags(html, fn) {
  const parts = String(html).split(/(<[^>]+>)/);
  let depth = 0;
  const protect = /^(?:code|pre|a|kbd|samp)$/i;
  return parts.map((p) => {
    const open = p.match(/^<([a-zA-Z0-9]+)\b/);
    const close = p.match(/^<\/([a-zA-Z0-9]+)>/);
    if (open && protect.test(open[1])) depth++;
    const out = p.startsWith("<") || depth > 0 ? p : fn(p);
    if (close && protect.test(close[1]) && depth) depth--;
    return out;
  }).join("");
}

function italicize(s) {
  // *emphasis* only. Opening/closing marks must not sit against a letter,
  // digit, backslash, or another *, so 3*4 + 5*6 and ***-**-1234 stay literal.
  return s.replace(/(?<![A-Za-z0-9\\*])\*(?![\s*])([^*\n]*?[^\s*])\*(?![A-Za-z0-9*])/g, "<em>$1</em>");
}

const TRIPLE_RE = /(?<!\*)\*\*\*(?![\s*])([^*\n]*?[^\s*])\*\*\*(?!\*)/g;
const BOLD_RE = /(?<!\*)\*\*(?!\s)((?:[^*\n]|(?<![A-Za-z0-9\\])\*(?![\s*])[^*\n]*?[^\s*]\*(?![A-Za-z0-9])|(?<!\*)\*(?!\*))+?)(?<!\s)\*\*(?!\*)/g;

function formatEmphasis(t) {
  const boldTokens = [];
  let out = t.replace(TRIPLE_RE, (_m, inner) => {
    const idx = boldTokens.length;
    boldTokens.push(`<strong><em>${inner}</em></strong>`);
    return `\u0000BLD${idx}\u0000`;
  });
  out = out.replace(BOLD_RE, (_m, inner) => {
    const idx = boldTokens.length;
    boldTokens.push(`<strong>${italicize(inner)}</strong>`);
    return `\u0000BLD${idx}\u0000`;
  });
  out = mapTextOutsideProtectedTags(out, italicize);
  return out.replace(/\u0000BLD(\d+)\u0000/g, (_m, idx) => boldTokens[Number(idx)] || "");
}

const REL_ANCHOR_RE = /^#[A-Za-z0-9][A-Za-z0-9_-]*$/;

function formatLinkLabel(label) {
  const codeTokens = [];
  const masked = label.replace(/`([^`]+)`/g, (_m, code) => {
    const idx = codeTokens.length;
    codeTokens.push(`<code>${code}</code>`);
    return `\u0000LTK${idx}\u0000`;
  });
  return formatEmphasis(masked).replace(/\u0000LTK(\d+)\u0000/g, (_m, idx) => codeTokens[Number(idx)] || "");
}

export function inline(s) {
  let t = escapeHtml(s);
  const tokens = [];
  t = t.replace(
    /`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^)\s]+|#[A-Za-z0-9][A-Za-z0-9_-]*)\)/g,
    (_m, code, label, url) => {
      const idx = tokens.length;
      if (code !== undefined) {
        tokens.push(`<code>${code}</code>`);
      } else if (REL_ANCHOR_RE.test(url)) {
        tokens.push(`<a href="${url}">${formatLinkLabel(label)}</a>`);
      } else {
        tokens.push(`<a href="${url}" target="_blank" rel="noopener noreferrer">${formatLinkLabel(label)}</a>`);
      }
      return `\u0000TOK${idx}\u0000`;
    }
  );
  t = formatEmphasis(t);
  t = mapTextOutsideProtectedTags(t, (seg) => seg.replace(/https?:\/\/[^\s<\u0000]+/g, (m) => {
    const trail = m.match(/[),.;:]+$/)?.[0] || "";
    const core = trail ? m.slice(0, -trail.length) : m;
    return `<a href="${core}" target="_blank" rel="noopener noreferrer">${core}</a>${trail}`;
  }));
  t = t.replace(/\u0000TOK(\d+)\u0000/g, (_m, idx) => tokens[Number(idx)] || "");
  return t;
}

export function splitRow(line) {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|")) s = s.slice(0, -1);
  return s.split("|").map((c) => c.trim());
}

function isSeparator(cells) {
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c.replace(/\s/g, "")));
}

function pad(row, n) {
  const out = row.slice();
  while (out.length < n) out.push("");
  return out;
}

export function renderTable(rows) {
  const filtered = rows.filter((r) => !isSeparator(r));
  if (!filtered.length) return "";
  const cols = Math.max(...filtered.map((r) => r.length));
  const head = filtered.length > 1 ? filtered[0] : null;
  const body = head ? filtered.slice(1) : filtered;
  const cells = (row, tag) => pad(row, cols).map((c) => `<${tag}>${inline(c)}</${tag}>`).join("");
  const headHtml = head ? `<thead><tr>${cells(head, "th")}</tr></thead>` : "";
  const bodyHtml = `<tbody>${body.map((r) => `<tr>${cells(r, "td")}</tr>`).join("")}</tbody>`;
  return `<div class="table-wrap" role="region" aria-label="Table"><table>${headHtml}${bodyHtml}</table></div>`;
}



const TERM_SKIP = new Set([
  "note", "notes", "for example", "e.g.", "e.g", "i.e.", "i.e",
  "see also", "warning", "tip", "hint", "remember", "important", "caution",
  "source", "update",
  "please note", "nb", "n.b.", "ps", "p.s.", "important note", "trap",
]);

const TERM_START_SKIP = new Set([
  "this", "the", "a", "an", "these", "those", "there", "it", "if", "when",
  "what", "how", "why", "for", "and", "or", "but", "in", "on", "at", "to",
  "of", "its", "their", "your", "our", "we", "you", "they", "please", "also",
  "here",
]);

const FUNCTION_WORDS = new Set([
  "and", "or", "of", "the", "for", "to", "in", "on", "a", "an", "vs", "vs.",
  "by", "as", "at", "with", "from", "into", "via", "also", "simply",
]);

const TRAILING_HEADS = new Set([
  "linux", "windows", "java", "macos", "android",
]);

// A single word in a term: letters (optional trademark), or a numeric token
// such as 802.11 / 800-53. Periods are not allowed in letter-words so
// "CSR. Hierarchy" cannot be one term.
const TERM_WORD = "(?:[A-Za-z][A-Za-z0-9+_'’/-]*[™®©]*|[0-9]+(?:\\.[0-9]+)+|[0-9]+[A-Za-z0-9+_'’/-]*)";
const TERM_BODY = TERM_WORD
  + "(?:[ \\t]+" + TERM_WORD + "|,[ \\t]+" + TERM_WORD + "|[ \\t]/[ \\t]+" + TERM_WORD + "|\\s*\\([^\\)]{1,90}\\))*"
  + "[ ™®©]*";

const TERM_ANCHORED = new RegExp("^(?:" + TERM_BODY + ")$");

function isSkipTerm(label) {
  const raw = String(label || "").trim().replace(/[.:]+$/, "");
  if (!raw) return true;
  if (raw.length > 120) return true;
  const lower = raw.toLowerCase();
  if (TERM_SKIP.has(lower)) return true;
  const words = raw.split(/\s+/);
  if (words.length > 14) return true;
  if (words.length >= 8 && !/\([^)]+\)/.test(raw)) return true;
  if (words.length >= 5 && !/\([^)]+\)/.test(raw) && /\b(is|are|was|were|pull|pulls|means|includes|requires|gather|gathers)\b/i.test(raw)) return true;
  const first = words[0].toLowerCase().replace(/[.,:]+$/, "");
  if (TERM_START_SKIP.has(first) && words.length >= 3) return true;
  return false;
}

function firstWordOk(label, atStartOfText) {
  const first = String(label || "").trim().split(/\s+/)[0] || "";
  if (/^[A-Z]/.test(first)) return true;
  if (atStartOfText && /^[a-z][a-z0-9+._-]*$/.test(first) && !/\s/.test(label.trim())) return true;
  return false;
}

function tokenizeTerm(label) {
  const out = [];
  const re = /\([^)]+\)|[A-Za-z0-9+_'’./-]+[™®©]*|,/g;
  let m;
  while ((m = re.exec(String(label || "")))) out.push(m[0]);
  return out;
}


function wordCount(s) {
  return String(s || "").trim().split(/\s+/).filter(Boolean).length;
}

function splitLongProse(text, limit = 110) {
  if (wordCount(text) <= limit) return null;
  const sentences = String(text).split(/(?<=[.!?])(?:[ \t]+|\s+)(?=[A-Z“"‘])/);
  if (sentences.length < 2) return null;
  const paras = [];
  let buf = [];
  let wc = 0;
  for (const sentence of sentences) {
    const w = wordCount(sentence);
    if (buf.length && wc + w > 80) {
      paras.push(buf.join(" "));
      buf = [sentence];
      wc = w;
    } else {
      buf.push(sentence);
      wc += w;
    }
  }
  if (buf.length) paras.push(buf.join(" "));
  return paras.length >= 2 ? paras : null;
}

function renderSeeAlso(text) {
  const m = String(text || "").trim().match(/^(?:\*\*)?See also:(?:\*\*)?\s*([\s\S]+)$/i);
  if (!m) return "";
  const rest = m[1].trim();
  if (!rest) return "";
  const parts = [];
  let buf = "";
  let depth = 0;
  for (const ch of rest) {
    if (ch === "[") depth++;
    else if (ch === "]") depth = Math.max(0, depth - 1);
    if ((ch === "," || ch === "·") && depth === 0) {
      const bit = buf.trim().replace(/^[;·,\s]+|[;·,\s]+$/g, "");
      if (bit) parts.push(bit);
      buf = "";
    } else buf += ch;
  }
  const last = buf.trim().replace(/^[;·,\s]+|[;·,\s]+$/g, "");
  if (last) parts.push(last);
  if (parts.length < 2) return "";
  return `<section id="panel-see-also" class="see-also-block" aria-label="See also"><h2 class="see-also-label" data-toc-skip>See also</h2><ul class="see-also-list">${parts.map((item) => `<li>${inline(item)}</li>`).join("")}</ul></section>`;
}

export function renderParagraph(trimmed) {
  const chunks = String(trimmed || "").split(/_{8,}/);
  if (chunks.length > 1) {
    return chunks.map((chunk) => renderParagraph(chunk.trim())).filter(Boolean).join('<hr class="notes-rule" />');
  }
  const see = renderSeeAlso(trimmed);
  if (see) return see;
  const runs = parseTermRuns(trimmed);
  if (runs) return renderTermRuns(runs);
  const paras = splitLongProse(trimmed);
  if (paras) return paras.map((para) => `<p>${inline(para)}</p>`).join("");
  return `<p>${inline(trimmed)}</p>`;
}

function wordKind(tok) {
  if (tok === ",") return "fn";
  if (tok.startsWith("(") && tok.endsWith(")")) return "paren";
  const bare = tok.replace(/[™®©]+$/g, "");
  if (FUNCTION_WORDS.has(bare.toLowerCase())) return "fn";
  if (/^\d/.test(bare)) return "num";
  if (/^[A-Z]{2,6}s?$/.test(bare) || /^[A-Z]{2,}\/[A-Z]{2,}/.test(bare)) return "acr";
  if (/^[A-Z]/.test(bare)) return "title";
  return "lower";
}

function isWellFormedTerm(label) {
  const tokens = tokenizeTerm(label);
  if (!tokens.length) return false;
  let mode = "title";
  let prev = "";
  for (let i = 0; i < tokens.length; i++) {
    const k = wordKind(tokens[i]);
    if (k === "title" && prev === "acr" && i > 0) {
      const rest = tokens.slice(i + 1).filter((t) => wordKind(t) !== "fn");
      const acrTok = tokens[i - 1] || "";
      const twoLetter = /^[A-Z]{2}s?$/.test(acrTok.replace(/[™®©]+$/g, ""));
      if (twoLetter || rest.length === 0) return false;
    }
    if (k === "title" && mode === "sentence") return false;
    if (k === "lower") mode = "sentence";
    if (k !== "fn" && k !== "paren") prev = k;
  }
  const first = tokens[0].replace(/[™®©]+$/g, "").toLowerCase();
  if (TRAILING_HEADS.has(first) && tokens.length >= 2 && wordKind(tokens[1]) === "title") {
    return false;
  }
  return true;
}

function packedBefore(text, index) {
  if (index <= 0) return true;
  if (/^\s+$/.test(text.slice(0, index))) return true;
  const ch = text.slice(Math.max(0, index - 16), index);
  // "image). Tokenisation:" and "device). SMTP:" are common in packed lists.
  if (/\)[.!?;:]?[ \t]$/.test(ch)) return true;
  if (/[A-Za-z0-9)\]}'’”`]["']?[ \t]$/.test(ch)) return true;
  if (/[A-Za-z0-9)'’”`][ \t]$/.test(ch)) return true;
  if (/:[ \t]$/.test(ch)) return true;
  if (/\d+\.[ \t]$/.test(ch)) return true; // 2. Delivery:
  if (/[*`"'”’)][.!?]?[ \t]$/.test(ch)) return true;
  if (/[A-Za-z]{2,}[.!?][ \t]$/.test(ch)) return true;
  return false;
}

function canStartTermAt(text, index, label, alreadyInRun) {
  if (index <= 0) return true;
  if (/^\s+$/.test(text.slice(0, index))) return true;
  if (packedBefore(text, index) && firstWordOk(label, false)) return true;
  const before = text.slice(Math.max(0, index - 12), index);
  if (/[A-Za-z]{2,}[.!?][ \t]$/.test(before) || /\)[.!?][ \t]$/.test(before) || /:[ \t]$/.test(before)) {
    const words = String(label || "").trim().split(/\s+/);
    if (words.length >= 2) return true;
    if (/\([^)]+\)/.test(label)) return true;
    if (/[A-Z]{2,}/.test(label) || /[-/]/.test(label)) return true;
    if (alreadyInRun && words.length === 1 && words[0].length >= 4) return true;
  }
  return false;
}

function backtickTerm(text, colonIndex) {
  const window = text.slice(Math.max(0, colonIndex - 80), colonIndex);
  const m = window.match(/`([A-Za-z][A-Za-z0-9+._/-]*)`$/);
  if (!m) return null;
  const absIdx = colonIndex - m[0].length;
  if (absIdx < 0) return null;
  return { index: absIdx, label: m[1] };
}

/** Longest well-formed term immediately before a ": " at colonIndex. */
function findTermBefore(text, colonIndex) {
  const tick = backtickTerm(text, colonIndex);
  if (tick && packedBefore(text, tick.index)) return tick;
  const windowStart = Math.max(0, colonIndex - 140);
  const window = text.slice(windowStart, colonIndex);
  let best = null;
  for (let s = 0; s < window.length; s++) {
    if (s > 0 && !/[\s,]$/.test(window[s - 1]) && window[s] !== "(") continue;
    const cand = window.slice(s).trim();
    if (!cand || !TERM_ANCHORED.test(cand) || isSkipTerm(cand)) continue;
    if (!isWellFormedTerm(cand)) continue;
    const absIdx = text.lastIndexOf(window.slice(s).replace(/^\s+/, ""), colonIndex - 1);
    if (absIdx < 0) continue;
    if (!firstWordOk(cand, absIdx === 0)) continue;
    if (!canStartTermAt(text, absIdx, cand, true) && absIdx !== 0) continue;
    const prep = text.slice(Math.max(0, absIdx - 8), absIdx);
    if (/\b(?:for|in|with|using|to|by|from|of|via|into|onto)[ \t]$/i.test(prep)) continue;
    if (!best || cand.length >= best.label.length) best = { index: absIdx, label: cand };
  }
  return best;
}

function findAllTermStarts(text) {
  const found = [];
  let from = 0;
  while (from < text.length) {
    const c = text.indexOf(": ", from);
    if (c < 0) break;
    const hit = findTermBefore(text, c);
    if (hit && (found.length === 0 ? (hit.index === 0 || canStartTermAt(text, hit.index, hit.label, false)) : hit.index >= (found[found.length - 1].colon + 2))) {
      found.push({ index: hit.index, label: hit.label, colon: c });
    }
    from = c + 2;
  }
  return found;
}

function peelTail(def) {
  const src = String(def || "");
  const m = src.match(/^([\s\S]*[.!?])[ \t]+([A-Z][\s\S]{15,})$/);
  if (!m) return { def: src, tail: "" };
  const tail = m[2].trim();
  if (/^(And|Or|But|Then|This|That|It|They|These|Those|There|Also|So)\b/.test(tail)) {
    return { def: src, tail: "" };
  }
  if (tail.includes(": ")) return { def: src, tail: "" };
  return { def: m[1].trim(), tail };
}

function isGlossaryStyleDef(def) {
  const d = String(def || "").trim();
  if (/^(?:A|An|The|Software|Security|Unauthorized|Information|Hardware|Data|Malware)\b/.test(d)) return true;
  if (/\b(?:designed|used to|type of|practice of)\b/i.test(d) && d.length < 400) return true;
  return false;
}

const MISSING_COLON = /(?:^|(?<=[a-z0-9)\]'’”"]))\s([A-Z][A-Za-z0-9+_'’/-]*(?:[ \t]+[A-Za-z][a-z]+){0,4})[ \t]+((?:A|An|The)[ \t][\s\S]+)$/;

function splitMissingColons(items) {
  if (!items || items.length < 2) return items;
  const out = [];
  for (const item of items) {
    const m = String(item.def || "").match(MISSING_COLON);
    if (m && firstWordOk(m[1], false) && isWellFormedTerm(m[1])) {
      const head = item.def.slice(0, item.def.lastIndexOf(m[1])).trim();
      if (head) out.push({ term: item.term, def: head });
      out.push({ term: m[1].trim(), def: m[2].trim() });
    } else {
      out.push(item);
    }
  }
  return out;
}

/** Split a packed "Term: definition Term2: definition" paragraph into items. */
function normalizeTermSource(text) {
  return String(text || "")
    .replace(/\)([A-Z])/g, ") $1")
    .replace(/(?<=[A-Za-z]{2})\.([A-Z])/g, ". $1")
    .replace(/\.(\d+)\.\s*/g, ". $1. ")
    .replace(/\?\.\s*/g, "? ")
    .replace(/\.{2,}/g, ". ");
}

export function parseTermRuns(text) {
  const src = normalizeTermSource(text);
  if (!src.includes(": ") && !src.includes("`:")) return null;
  const starts = findAllTermStarts(src);
  if (!starts.length) return null;
  const prefix = src.slice(0, starts[0].index).trim();
  let items = starts.map((st, i) => {
    const defStart = st.colon + 2;
    const defEnd = i + 1 < starts.length ? starts[i + 1].index : src.length;
    return { term: st.label, def: src.slice(defStart, defEnd).trim() };
  });
  items = splitMissingColons(items);
  let tail = "";
  if (items.length) {
    const peeled = peelTail(items[items.length - 1].def);
    items[items.length - 1].def = peeled.def;
    tail = peeled.tail;
  }
  if (items.length >= 2 && termsLookLikeList(items)) return { prefix, items, tail };
  if (items.length === 1 && !prefix && isGlossaryStyleDef(items[0].def)) {
    return { prefix, items, tail };
  }
  return null;
}

function termsLookLikeList(items) {
  if (!items || !items.length) return false;
  // Dense glossary dumps are already well parsed; do not reject long official names.
  if (items.length >= 4) return true;
  const sentencey = /\b(is|are|was|were|deserves|releases|builds|means|includes|requires)\b/i;
  const opener = /^(The|This|A|An|All|It|There|These|Those)\b/;
  return items.every((it) => {
    const words = String(it.term).trim().split(/\s+/);
    if (words.length > 8 && !/\([^)]+\)/.test(it.term)) return false;
    if (opener.test(it.term) && words.length >= 2) return false;
    if (sentencey.test(it.term)) return false;
    return true;
  });
}

export function renderTermRuns(parsed) {
  if (!parsed || !parsed.items || !parsed.items.length) return "";
  const parts = [];
  if (parsed.prefix) parts.push(`<p>${inline(parsed.prefix)}</p>`);
  const rows = parsed.items.map((item) => {
    const id = termLinker ? String(termLinker(item.term) || "").trim().replace(/^#/, "") : "";
    const name = id
      ? `<a class="term-run-link" href="#${escapeHtml(id)}">${inline(item.term)}</a>`
      : `<span class="term-run-name">${inline(item.term)}</span>`;
    return `<div class="term-item"><dt>${name}</dt><dd>${inline(item.def)}</dd></div>`;
  }).join("");
  parts.push(`<dl class="term-run">${rows}</dl>`);
  if (parsed.tail) parts.push(`<p class="term-run-tail">${inline(parsed.tail)}</p>`);
  return parts.join("");
}

export function studyCalloutKind(title) {
  const t = String(title || "").replace(/[:.]+$/, "").trim();
  if (/^exam tips?$/i.test(t) || /^exam point$/i.test(t) || /^exam clue$/i.test(t)) return "exam";
  if (/^memory aids?$/i.test(t)) return "memory";
  return "";
}

export function wrapStudyCallout(kind, innerHtml) {
  const label = kind === "exam" ? "Exam tips" : "Memory aids";
  const id = kind === "exam" ? "panel-exam-tips" : "panel-memory-aids";
  return `<section id="${id}" class="study-callout study-callout-${kind}"><div class="study-callout-label">${label}</div>${innerHtml}</section>`;
}

export function collectUntilHeading(lines, start, level) {
  const inner = [];
  let i = start;
  while (i < lines.length) {
    const t = lines[i].trim();
    const h = t.match(/^(#{1,6})\s+/);
    if (h && h[1].length <= level) break;
    inner.push(lines[i]);
    i++;
  }
  return { inner, next: i };
}


const DIAGRAM_TAGS = new Set([
  "svg", "g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon",
  "text", "tspan", "title", "desc", "defs", "marker", "use", "clippath",
  "lineargradient", "radialgradient", "stop", "symbol", "a",
]);

const DIAGRAM_ATTR = new Set([
  "viewbox", "width", "height", "x", "y", "cx", "cy", "r", "rx", "ry", "dx", "dy",
  "x1", "y1", "x2", "y2", "d", "points", "fill", "stroke", "stroke-width",
  "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "stroke-miterlimit",
  "opacity", "fill-opacity", "stroke-opacity", "transform", "font-size",
  "font-family", "font-weight", "font-style", "letter-spacing", "text-anchor",
  "dominant-baseline", "alignment-baseline", "xml:space", "class", "id", "role",
  "aria-label", "aria-labelledby", "aria-describedby", "aria-hidden", "xmlns",
  "overflow", "preserveaspectratio", "marker-end", "marker-start", "marker-mid",
  "markerwidth", "markerheight", "refx", "refy", "orient", "clip-path",
  "gradientunits", "offset", "stop-color", "stop-opacity", "href", "xlink:href",
  "tabindex", "data-acr", "data-branch", "data-expand",
  "data-part", "data-dx", "data-dy",
]);

function isSafeDiagramUrl(val) {
  const s = String(val || "").trim();
  return s.startsWith("#") && !s.startsWith("#javascript");
}

function sanitizeDiagramNode(src, doc) {
  if (src.nodeType === 3 || src.nodeType === 4) {
    return doc.createTextNode(src.nodeValue);
  }
  if (src.nodeType !== 1) return null;
  const tag = src.tagName.toLowerCase();
  if (!DIAGRAM_TAGS.has(tag)) return null;
  const SVG_TAG_CASE = {
    clippath: "clipPath",
    lineargradient: "linearGradient",
    radialgradient: "radialGradient",
  };
  const SVG_ATTR_CASE = {
    viewbox: "viewBox",
    preserveaspectratio: "preserveAspectRatio",
    markerwidth: "markerWidth",
    markerheight: "markerHeight",
    refx: "refX",
    refy: "refY",
    gradientunits: "gradientUnits",
  };
  const outName = SVG_TAG_CASE[tag] || tag;
  const out = doc.createElementNS("http://www.w3.org/2000/svg", outName);
  for (const attr of [...src.attributes]) {
    const name = attr.name;
    const lname = name.toLowerCase();
    if (lname.startsWith("on") || lname === "style") continue;
    if (!DIAGRAM_ATTR.has(lname)) continue;
    const val = attr.value;
    if (lname === "href" || lname === "xlink:href") {
      if (!isSafeDiagramUrl(val)) continue;
    }
    if (/^\s*(?:javascript|data|vbscript):/i.test(val)) continue;
    out.setAttribute(SVG_ATTR_CASE[lname] || name, val);
  }
  for (const child of src.childNodes) {
    const next = sanitizeDiagramNode(child, doc);
    if (next) out.appendChild(next);
  }
  return out;
}

export function sanitizeOneSvg(chunk) {
  const src = String(chunk || "").trim();
  if (!src || typeof DOMParser === "undefined") return "";
  let parsed;
  try {
    parsed = new DOMParser().parseFromString(src, "image/svg+xml");
  } catch {
    return "";
  }
  if (parsed.querySelector("parsererror")) {
    try {
      parsed = new DOMParser().parseFromString(src, "text/html");
    } catch {
      return "";
    }
  }
  const svg = parsed.querySelector("svg");
  if (!svg) return "";
  const out = sanitizeDiagramNode(svg, document);
  if (!out || out.tagName.toLowerCase() !== "svg") return "";
  if (!out.getAttribute("xmlns")) out.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  if (!out.getAttribute("role")) out.setAttribute("role", "img");
  return out.outerHTML;
}

export function sanitizeDiagramSvg(raw) {
  const match = String(raw || "").match(/<svg\b[\s\S]*?<\/svg>/i);
  return match ? sanitizeOneSvg(match[0]) : "";
}

function parseNumberedItems(text) {
  const lines = String(text || "").replace(/\r\n/g, "\n").split("\n");
  const intro = [];
  const items = [];
  let cur = null;
  let inFence = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^```/.test(trimmed)) {
      inFence = !inFence;
      if (cur) cur.lines.push(line);
      else intro.push(line);
      continue;
    }
    if (!inFence) {
      const m = line.match(/^\s*(\d+)[.)]\s+(.*)$/);
      if (m) {
        if (cur) items.push(cur);
        cur = { n: Number(m[1]), lines: [m[2]] };
        continue;
      }
    }
    if (cur) cur.lines.push(line);
    else intro.push(line);
  }
  if (cur) items.push(cur);
  return {
    intro: intro.join("\n").trim(),
    items: items.map((it) => ({ n: it.n, body: it.lines.join("\n").trim() })),
  };
}

/**
 * Pair numbered questions and answers for collapsible Practice accordions.
 * Returns null when freeform text doesn't cleanly pair so callers can fall back.
 */
export function extractPracticePairs(questions, answers) {
  const qParsed = parseNumberedItems(questions);
  const aParsed = parseNumberedItems(answers);
  if (!qParsed.items.length || !aParsed.items.length) return null;
  const ansByNum = new Map();
  for (const a of aParsed.items) {
    if (!ansByNum.has(a.n)) ansByNum.set(a.n, a.body);
  }
  const pairs = [];
  for (const q of qParsed.items) {
    if (!ansByNum.has(q.n)) return null;
    pairs.push({ n: q.n, q: q.body, a: ansByNum.get(q.n) });
  }
  return { intro: qParsed.intro, pairs };
}
