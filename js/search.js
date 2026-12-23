/**
 * In-memory full-text index for unlocked topics.
 * Built once after the branches decrypt, then patched when My notes change.
 * The index holds titles, personal notes (`kc-notes-v1`), and body text
 * (summary, original wording, tidy, expanded, key points, and key terms).
 * Puzzle fences contribute only their title, prompt and tile text; diagram
 * fences contribute only their caption. The raw JSON and SVG are dropped.
 * It is never written to disk.
 */

const FILTERS = new Set(["all", "note", "bookmark", "due"]);

function escapeReg(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Short or ALL-CAPS queries must match a whole token, not a substring of a longer word. */
export function isAcronymAwareQuery(raw) {
  const t = String(raw || "").trim();
  if (t.length < 2) return false;
  if (/^[A-Z0-9][A-Z0-9/+\-]{1,11}$/.test(t) && /[A-Z]/.test(t)) return true;
  if (t.length <= 4 && /^[A-Za-z][A-Za-z0-9]*$/.test(t)) return true;
  return false;
}

function isWordCode(c) {
  return (c >= 48 && c <= 57) || (c >= 97 && c <= 122) || (c >= 65 && c <= 90);
}

/**
 * Callers pass lowercased text and a lowercased query. Acronym queries match
 * only as a whole token (same rule as the old regex, but found with indexOf,
 * which is several times faster on long bodies).
 */
function makeFinder(q, acronym) {
  if (!acronym) return (hay) => (hay ? hay.indexOf(q) : -1);
  const len = q.length;
  return (hay) => {
    if (!hay) return -1;
    let at = hay.indexOf(q);
    while (at >= 0) {
      if ((at === 0 || !isWordCode(hay.charCodeAt(at - 1))) && !isWordCode(hay.charCodeAt(at + len))) return at;
      at = hay.indexOf(q, at + 1);
    }
    return -1;
  };
}

/**
 * Strip :::puzzle and :::diagram fences so the search index matches
 * readable text (a puzzle's title, prompt and tile labels, or a
 * diagram's caption) and never raw JSON, SVG markup or fence keywords.
 */
export function plainTextForSearch(text) {
  let s = String(text ?? "").replace(/\r\n/g, "\n");
  s = s.replace(/^:::puzzle[ \t]*\n[\s\S]*?(?:^:::[ \t]*$|(?![\s\S]))/gm, puzzlePlain);
  s = s.replace(/^:::diagram(?:[ \t]+[^\n]*)?\n[\s\S]*?(?:^:::[ \t]*$|(?![\s\S]))/gm, diagramPlain);
  s = s.replace(/<svg\b[\s\S]*?<\/svg>/gi, " ");
  return s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n");
}

function puzzlePlain(block) {
  const body = String(block).replace(/^:::puzzle[ \t]*\n/, "").replace(/\n:::[ \t]*$/, "");
  const lines = body.split("\n");
  const at = lines.findIndex((ln) => /^\s*<svg\b/i.test(ln));
  const json = (at < 0 ? lines : lines.slice(0, at)).join("\n");
  let data;
  try { data = JSON.parse(json); } catch { return ""; }
  if (!data || typeof data !== "object" || Array.isArray(data)) return "";
  const bits = [];
  const push = (v) => {
    const t = v == null ? "" : String(v).replace(/\s+/g, " ").trim();
    if (t) bits.push(t);
  };
  push(data.title);
  push(data.prompt);
  if (Array.isArray(data.tiles)) {
    for (const t of data.tiles) {
      if (typeof t === "string" || typeof t === "number") push(t);
      else if (t && typeof t === "object") push(t.text ?? t.label);
    }
  }
  return bits.join("\n");
}

function diagramPlain(block) {
  const first = String(block).split("\n", 1)[0] || "";
  return first.replace(/^:::diagram\b[ \t]*/, "").trim();
}

/**
 * Drop link targets so a source line like `[NIST SP 800-63](https://…)` is
 * indexed by its title only. URLs typed as plain text (e.g. "https://
 * padlock") are content and stay.
 */
export function stripLinkTargets(text) {
  return String(text ?? "")
    .replace(/\]\(\s*<?(?:[a-z][a-z0-9+.-]*:|#|\/|\.)[^)\s]*>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/gi, "]")
    .replace(/<(?:https?|mailto):[^>\s]+>/gi, "");
}

function addPart(parts, text) {
  const raw = typeof text === "string" ? text : String(text ?? "");
  const s = plainTextForSearch(stripLinkTargets(raw));
  if (!s.trim()) return;
  parts.push({ text: s, lower: s.toLowerCase() });
}

function bodyParts(node) {
  const parts = [];
  addPart(parts, node?.summary);
  const primaryText = String(node?.text ?? "").trim() ? node.text : node?.tidy;
  addPart(parts, primaryText);
  addPart(parts, node?.tidy);
  addPart(parts, node?.expanded);
  if (Array.isArray(node?.keyPoints) && node.keyPoints.length) {
    addPart(parts, node.keyPoints.map((item) => String(item ?? "")).join("\n"));
  }
  if (Array.isArray(node?.keyTerms) && node.keyTerms.length) {
    addPart(parts, node.keyTerms.map((item) => `${item?.term || ""} ${item?.def || ""}`).join("\n"));
  }
  const docs = Array.isArray(node?.docs) ? node.docs.join(" ") : "";
  const tags = Array.isArray(node?.tags) ? node.tags.join(" ") : "";
  addPart(parts, [docs, tags].filter(Boolean).join(" "));
  return parts;
}

function recordFor(id, node, noteRec) {
  const title = String(node?.title || "");
  const note = plainTextForSearch(typeof noteRec?.text === "string" ? noteRec.text : "");
  const parts = bodyParts(node);
  const at = Number(noteRec?.updatedAt);
  return {
    id,
    title,
    titleLower: title.toLowerCase(),
    note,
    noteLower: note.toLowerCase(),
    hasNote: Boolean(note.trim()),
    noteUpdatedAt: note.trim() && Number.isFinite(at) ? at : 0,
    parts,
    bodyLower: parts.map((part) => part.lower).join("\n"),
  };
}

/** `{ byId, order }` from the compendium index, plus the `kc-notes-v1` map. */
export function createSearchIndex(index, notes = {}) {
  const byId = new Map();
  const order = [];
  const ids = Array.isArray(index?.order) ? index.order : [];
  const nodes = index?.byId;
  if (!nodes || typeof nodes.get !== "function") return { byId, order };
  const noteMap = notes && typeof notes === "object" ? notes : {};
  for (const rawId of ids) {
    const id = String(rawId);
    const node = nodes.get(rawId) || nodes.get(id);
    if (!node) continue;
    byId.set(id, recordFor(id, node, noteMap[id]));
    order.push(id);
  }
  return { byId, order };
}

/** Replace one topic's personal note without rebuilding the body text. */
export function patchSearchNote(searchIndex, id, noteText, updatedAt = 0) {
  const rec = searchIndex?.byId?.get(String(id || ""));
  if (!rec) return searchIndex;
  const note = plainTextForSearch(typeof noteText === "string" ? noteText : String(noteText ?? ""));
  rec.note = note;
  rec.noteLower = note.toLowerCase();
  rec.hasNote = Boolean(note.trim());
  const at = Number(updatedAt);
  rec.noteUpdatedAt = rec.hasNote && Number.isFinite(at) ? at : 0;
  if (searchIndex.vocab) addWords(searchIndex.vocab, rec.noteLower, rec.id);
  return searchIndex;
}

function clipSnippet(raw, idx, len, radius) {
  const start = Math.max(0, idx - radius);
  const end = Math.min(raw.length, idx + len + radius);
  return {
    before: (start > 0 ? "…" : "") + raw.slice(start, idx),
    match: raw.slice(idx, idx + len),
    after: raw.slice(idx + len, end) + (end < raw.length ? "…" : ""),
  };
}

/** Short window around the first match. `match` keeps the original casing. */
export function snippetAround(text, query, { acronym = false, radius = 48 } = {}) {
  const raw = String(text || "").replace(/\s+/g, " ").trim();
  const q = String(query || "").trim();
  if (!raw || q.length < 1) return null;
  const ql = q.toLowerCase();
  const idx = makeFinder(ql, acronym)(raw.toLowerCase());
  if (idx < 0) return null;
  const slice = raw.slice(idx, idx + q.length);
  if (slice.toLowerCase() === ql) return clipSnippet(raw, idx, q.length, radius);
  const m = new RegExp(escapeReg(q), "i").exec(raw);
  if (!m) return null;
  return clipSnippet(raw, m.index, m[0].length, radius);
}

function titleRank(titleLower, q, find) {
  if (!titleLower) return -1;
  if (titleLower === q) return 0;
  const idx = find(titleLower);
  if (idx < 0) return -1;
  if (idx === 0) return 1;
  return 2;
}

function firstBodyText(rec, find) {
  if (!rec.bodyLower || find(rec.bodyLower) < 0) return "";
  for (const part of rec.parts) {
    if (find(part.lower) >= 0) return part.text;
  }
  return "";
}

function asSet(value) {
  if (!value) return new Set();
  if (value instanceof Set) return value;
  return new Set(value);
}

function passesFilter(rec, filter, bookmarks, dueIds) {
  if (filter === "note") return rec.hasNote;
  if (filter === "bookmark") return bookmarks.has(rec.id);
  if (filter === "due") return dueIds.has(rec.id);
  return true;
}

/**
 * Ranked hits. Titles outrank personal notes, which outrank body text.
 * An empty query with filter `note`, `bookmark`, or `due` lists those topics.
 * Filter `all` with a query shorter than 2 characters returns nothing.
 *
 * @returns {{id: string, rank: number, field: string, snippet: {before: string, match: string, after: string}|null, noteMatch: boolean}[]}
 */
export function searchTopics(searchIndex, {
  query = "",
  filter = "all",
  bookmarks = null,
  dueIds = null,
  docKeep = null,
  expandAbbr = null,
} = {}) {
  const order = searchIndex?.order || [];
  const byId = searchIndex?.byId;
  if (!byId || !order.length) return [];
  const active = FILTERS.has(filter) ? filter : "all";
  const raw = String(query || "").trim();
  const q = raw.toLowerCase();
  const textSearch = q.length >= 2;
  if (!textSearch && active === "all") return [];
  const bookmarkSet = asSet(bookmarks);
  const dueSet = asSet(dueIds);
  const orderIndex = new Map(order.map((id, i) => [id, i]));
  const pool = [];
  for (const id of order) {
    if (docKeep && !docKeep.has(id)) continue;
    const rec = byId.get(id);
    if (rec && passesFilter(rec, active, bookmarkSet, dueSet)) pool.push(rec);
  }

  if (!textSearch) {
    const hits = pool.map((rec) => ({
      id: rec.id,
      rank: 5,
      field: "browse",
      snippet: null,
      noteMatch: false,
      noteUpdatedAt: rec.noteUpdatedAt || 0,
    }));
    if (active === "note") {
      hits.sort((a, b) => (b.noteUpdatedAt || 0) - (a.noteUpdatedAt || 0) || orderIndex.get(a.id) - orderIndex.get(b.id));
    } else if (active === "bookmark") {
      const pos = new Map();
      let i = 0;
      for (const id of bookmarkSet) {
        if (!pos.has(id)) pos.set(id, i++);
      }
      hits.sort((a, b) => (pos.get(a.id) ?? 0) - (pos.get(b.id) ?? 0));
    }
    return hits;
  }

  const byOrder = (a, b) => a.rank - b.rank || orderIndex.get(a.id) - orderIndex.get(b.id);
  const hits = scoreQuery(pool, raw, isAcronymAwareQuery(raw)).sort(byOrder);
  // Extra matches never reorder the exact ones: they rank below every exact hit.
  const alts = alternativeQueries(searchIndex, raw, hits.length, expandAbbr);
  if (!alts.length) return hits;
  const seen = new Set(hits.map((hit) => hit.id));
  const used = [];
  alts.forEach((alt, i) => {
    const near = idsContaining(searchIndex, alt.query);
    if (near && !near.size) return;
    const extra = scoreQuery(pool.filter((rec) => (!near || near.has(rec.id)) && !seen.has(rec.id)), alt.query, false, true);
    if (!extra.length) return;
    used.push(alt);
    for (const hit of extra.sort(byOrder)) {
      seen.add(hit.id);
      // Snippets only for rows the dropdown can show; the rest are just map highlights.
      const src = hit.snippetSource;
      delete hit.snippetSource;
      if (src && hits.length < SNIPPET_ROWS) hit.snippet = snippetAround(src, alt.query);
      hits.push({ ...hit, rank: 10 + i * 10 + hit.rank, alt: alt.query, via: alt.via });
    }
  });
  hits.alternatives = used;
  return hits;
}

const SNIPPET_ROWS = 40;

function scoreQuery(pool, raw, acronym, lazySnippet = false) {
  const q = raw.toLowerCase();
  const find = makeFinder(q, acronym);
  const hits = [];
  for (const rec of pool) {
    const tRank = titleRank(rec.titleLower, q, find);
    const noteHit = Boolean(rec.noteLower) && find(rec.noteLower) >= 0;
    let bodyText = "";
    if (tRank < 0 && !noteHit) {
      bodyText = firstBodyText(rec, find);
      if (!bodyText) continue;
    }
    let rank = 4;
    let field = "body";
    if (tRank >= 0) {
      rank = tRank;
      field = "title";
    } else if (noteHit) {
      rank = 3;
      field = "note";
    }
    const source = noteHit ? rec.note : bodyText;
    if (lazySnippet) {
      hits.push({ id: rec.id, rank, field, snippet: null, noteMatch: noteHit, snippetSource: source });
      continue;
    }
    const snippet = source ? snippetAround(source, raw, { acronym }) : null;
    hits.push({ id: rec.id, rank, field, snippet, noteMatch: noteHit });
  }
  return hits;
}

/* ---------- Typo tolerance and acronym expansion ---------- */

/** Below this many exact hits, close spellings are tried too. */
export const FEW_HITS = 5;
const MIN_FUZZY_LEN = 4;
const MAX_ALTS = 2;

function addWords(vocab, lower, id) {
  for (const w of String(lower || "").split(/[^a-z0-9]+/)) {
    if (w.length < MIN_FUZZY_LEN - 1 || w.length > 40) continue;
    const n = vocab.count.get(w);
    if (n) {
      vocab.count.set(w, n + 1);
      const ids = vocab.ids.get(w);
      if (ids[ids.length - 1] !== id) ids.push(id);
    } else {
      vocab.count.set(w, 1);
      vocab.ids.set(w, [id]);
      (vocab.byLen[w.length] ||= []).push(w);
    }
  }
}

/**
 * Every distinct word (3+ letters) in titles, notes and bodies: how often it
 * appears, which topics use it, and the words bucketed by length. Built once.
 */
export function searchVocab(searchIndex) {
  if (searchIndex.vocab) return searchIndex.vocab;
  const vocab = { count: new Map(), ids: new Map(), byLen: [] };
  for (const rec of searchIndex.byId.values()) {
    addWords(vocab, `${rec.titleLower}\n${rec.noteLower}\n${rec.bodyLower}`, rec.id);
  }
  searchIndex.vocab = vocab;
  return vocab;
}

/**
 * Topics that contain every word of `q` (a superset of what scoreQuery accepts
 * for a whole-word phrase), or null when `q` has no indexable word.
 */
function idsContaining(searchIndex, q) {
  const vocab = searchVocab(searchIndex);
  const words = q.split(/[^a-z0-9]+/).filter((w) => w.length >= MIN_FUZZY_LEN - 1);
  if (!words.length) return null;
  // A word also stands for longer words it starts (certificate → certificates).
  const topicsFor = (w) => {
    const ids = new Set(vocab.ids.get(w) || []);
    for (let len = w.length + 1; len < vocab.byLen.length; len++) {
      for (const other of vocab.byLen[len] || []) {
        if (other.startsWith(w)) for (const id of vocab.ids.get(other)) ids.add(id);
      }
    }
    return ids;
  };
  const sets = words.map(topicsFor).sort((x, y) => x.size - y.size);
  let out = sets[0];
  for (const keep of sets.slice(1)) {
    if (!out.size) break;
    out = new Set([...out].filter((id) => keep.has(id)));
  }
  return out;
}

/** Build the typo-tolerance word list ahead of time (called in idle time after unlock). */
export function warmSearchExtras(searchIndex) {
  if (searchIndex?.byId) searchVocab(searchIndex);
}

/** Edits allowed for a word of this length: 1 for 4–6 letters, 2 for 7+. */
export function fuzzyBudget(len) {
  return len >= 7 ? 2 : len >= MIN_FUZZY_LEN ? 1 : 0;
}

/** Damerau-Levenshtein (adjacent swaps count as one edit), giving up once it passes `max`. */
export function editDistance(a, b, max = 2) {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > max) return max + 1;
  let prev2 = null;
  let prev = new Array(lb + 1);
  for (let j = 0; j <= lb; j++) prev[j] = j;
  for (let i = 1; i <= la; i++) {
    const cur = new Array(lb + 1);
    cur[0] = i;
    let rowMin = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j++) {
      const cb = b.charCodeAt(j - 1);
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca === cb ? 0 : 1));
      if (prev2 && i > 1 && j > 1 && ca === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === cb) {
        v = Math.min(v, prev2[j - 2] + 1);
      }
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[lb];
}

/** Known words within the edit budget of `word`, closest then most common first. */
export function closeWords(vocab, word, limit = MAX_ALTS) {
  const max = fuzzyBudget(word.length);
  if (!max) return [];
  const found = [];
  for (let len = word.length - max; len <= word.length + max; len++) {
    for (const w of vocab.byLen[len] || []) {
      if (w === word) continue;
      const d = editDistance(word, w, max);
      if (d <= max) found.push({ w, d, n: vocab.count.get(w) || 0 });
    }
  }
  found.sort((x, y) => x.d - y.d || y.n - x.n || (x.w < y.w ? -1 : 1));
  // Only the closest spellings: one typo away beats two.
  const best = found.length ? found[0].d : 0;
  return found.filter((x) => x.d === best).slice(0, limit).map((x) => x.w);
}

function alternativeQueries(searchIndex, raw, exactCount, expandAbbr) {
  const out = [];
  const q = raw.toLowerCase();
  const push = (query, via) => {
    const t = String(query || "").trim().toLowerCase();
    if (t.length >= 2 && t !== q && !out.some((a) => a.query === t)) out.push({ query: t, via });
  };
  // Acronym → its spelled-out form from the abbreviation list, then close spellings.
  if (exactCount >= FEW_HITS) return out;
  if (typeof expandAbbr === "function" && /^[A-Za-z0-9][A-Za-z0-9/+&.\-]{1,11}$/.test(raw)) {
    for (const ex of expandAbbr(raw) || []) push(ex, "abbr");
  }
  const words = q.split(/\s+/).filter(Boolean);
  if (!words.some((w) => w.length >= MIN_FUZZY_LEN && /^[a-z0-9]+$/.test(w))) return out;
  const vocab = searchVocab(searchIndex);
  const options = words.map((w) => (
    w.length >= MIN_FUZZY_LEN && /^[a-z0-9]+$/.test(w) && !vocab.count.has(w) ? closeWords(vocab, w) : []
  ));
  if (words.length === 1) {
    for (const w of options[0]) push(w, "fuzzy");
  } else if (options.some((o) => o.length)) {
    push(words.map((w, i) => options[i][0] || w).join(" "), "fuzzy");
  }
  return out;
}

/** Card ids are `q:<nodeId>:<n>`, `t:<nodeId>:<slug>`, or `k:<nodeId>`. */
export function nodeIdFromCardId(cardId) {
  const s = String(cardId || "");
  const kind = s.charAt(0);
  if ((kind !== "q" && kind !== "t" && kind !== "k") || s.charAt(1) !== ":") return "";
  const rest = s.slice(2);
  if (!rest) return "";
  if (kind === "k") return rest;
  const cut = rest.lastIndexOf(":");
  if (cut <= 0) return "";
  return rest.slice(0, cut);
}
