// Pure and DOM visual polish helpers: semantic log/CLI terminal highlighting,
// copy controls, Aa reading text-size state, reading progress bar, table scroll
// edge indicators, and restrained per-subject accent mapping.
//
// Layering rule: imports only ./notes-markup.js (zero state.js dependency).

import { escapeHtml } from "./notes-markup.js";

export const TEXT_SIZE_KEY = "kc.textSize.v1";
export const TEXT_SIZES = Object.freeze(["compact", "default", "large"]);

/** Restrained per-subject muted tactical accent variables (all 12 slugs & root IDs). */
export const SUBJECT_ACCENTS = Object.freeze({
  cybersecurity: "var(--subj-cybersecurity)",
  cyber: "var(--subj-cybersecurity)",
  networking: "var(--subj-networking)",
  net: "var(--subj-networking)",
  software: "var(--subj-software)",
  "s-software": "var(--subj-software)",
  hardware: "var(--subj-hardware)",
  "s-computers": "var(--subj-hardware)",
  electrical: "var(--subj-electrical)",
  "s-electrical": "var(--subj-electrical)",
  physics: "var(--subj-physics)",
  "s-physics": "var(--subj-physics)",
  chemistry: "var(--subj-chemistry)",
  "s-chemistry": "var(--subj-chemistry)",
  ai: "var(--subj-ai)",
  "s-ai": "var(--subj-ai)",
  biology: "var(--subj-biology)",
  p2: "var(--subj-biology)",
  logic: "var(--subj-logic)",
  "s-logic": "var(--subj-logic)",
  humanities: "var(--subj-humanities)",
  "s-humanities": "var(--subj-humanities)",
  language: "var(--subj-language)",
  "s-language": "var(--subj-language)",
});

export function subjectAccentVar(slugOrId) {
  const key = String(slugOrId || "").trim();
  if (!key || !Object.prototype.hasOwnProperty.call(SUBJECT_ACCENTS, key)) {
    return "var(--teal)";
  }
  return SUBJECT_ACCENTS[key];
}

export function subjectPillHtml(title, accentVar) {
  const label = String(title || "").trim();
  if (!label) return "";
  const color = accentVar || "var(--teal)";
  return `<span class="subject-pill" style="--c:${escapeHtml(color)}"><span class="subject-pill-dot" aria-hidden="true"></span>${escapeHtml(label)}</span>`;
}

// === Reading text-size state (Compact / Default / Large) ====================

export function normalizeTextSize(val) {
  const v = String(val || "").trim().toLowerCase();
  if (v === "compact" || v === "large") return v;
  return "default";
}

export function readTextSize(storage) {
  try {
    return normalizeTextSize(storage?.getItem(TEXT_SIZE_KEY));
  } catch {
    return "default";
  }
}

export function writeTextSize(storage, size) {
  const norm = normalizeTextSize(size);
  try {
    if (norm === "default") storage?.removeItem(TEXT_SIZE_KEY);
    else storage?.setItem(TEXT_SIZE_KEY, norm);
  } catch { /* ignore */ }
  return norm;
}

export function nextTextSize(current) {
  const norm = normalizeTextSize(current);
  // Cycle default -> large -> compact -> default
  if (norm === "default") return "large";
  if (norm === "large") return "compact";
  return "default";
}

export function textSizeLabel(size) {
  const norm = normalizeTextSize(size);
  if (norm === "compact") return "Compact";
  if (norm === "large") return "Large";
  return "Default";
}

export function applyTextSize(size, doc = typeof document !== "undefined" ? document : null, btn = null) {
  const norm = normalizeTextSize(size);
  if (doc?.documentElement) {
    doc.documentElement.dataset.textSize = norm;
  }
  if (btn) {
    const next = nextTextSize(norm);
    btn.dataset.size = norm;
    btn.textContent = norm === "large" ? "Aa+" : norm === "compact" ? "Aa−" : "Aa";
    btn.setAttribute("aria-label", `Reading text size: ${textSizeLabel(norm)}. Switch to ${textSizeLabel(next)}.`);
    btn.title = `Text size: ${textSizeLabel(norm)} (click for ${textSizeLabel(next)})`;
  }
  return norm;
}

// === Semantic Log & CLI Terminal Cards ======================================

const FENCE_BADGE = {
  sql: "SQL",
  http: "HTTP",
  json: "JSON",
  bash: "CLI",
  sh: "CLI",
  shell: "CLI",
  zsh: "CLI",
  powershell: "CLI",
  ps1: "CLI",
  cmd: "CLI",
  bat: "CLI",
  console: "CLI",
  log: "LOG",
  logs: "LOG",
  text: "TEXT",
  txt: "TEXT",
  plain: "TEXT",
  plaintext: "TEXT",
  python: "PYTHON",
  py: "PYTHON",
};

const CLI_CMD_RE = /(?:^|[;&|]\s*|^\s*[$#]\s+)(?:sudo\s+)?(?:grep|egrep|fgrep|awk|sed|cut|sort|uniq|ss|ip|dig|tcpdump|journalctl|iptables|nft|chmod|chown|umask|find|ssh|sshd|systemctl|curl|wget|nc|nmap|openssl|powershell(?:\.exe)?|robocopy|diskpart|lsof)\b/im;
const CLI_PIPE_RE = /\|\s*(?:grep|egrep|fgrep|awk|sed|cut|sort|uniq|head|tail|wc|tr|xargs|tee|less|jq)\b/i;
const PLAIN_TRACE_RE = /(?:^\s*[-+=]{3,}|^\s*[^|;\n]{2,}\s+\|\s+[^|;\n]{2,}|-->|→|\bPARSE\s+[A-Z]\b|\bStep\s+[A-Z0-9]\b)/m;
const CODE_SYNTAX_RE = /\b(?:const|let|var|function|return|import|export|class|def|public|private)\b|[;{}]/;

export function detectCodeBadge(rawText, langClass = "") {
  const langMatch = String(langClass || "").match(/\blanguage-([a-z0-9_-]+)\b/i);
  const lang = langMatch ? langMatch[1].toLowerCase() : "";
  if (lang && Object.prototype.hasOwnProperty.call(FENCE_BADGE, lang)) {
    return FENCE_BADGE[lang];
  }

  const src = String(rawText || "");
  if (/\b(?:SELECT\b[\s\S]{0,60}\bFROM|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|UNION\s+SELECT|OR\s+1\s*=\s*1)\b/i.test(src)) {
    return "SQL";
  }
  if (/^\s*(?:GET|POST|PUT|DELETE|HEAD|PATCH|OPTIONS)\s+\/\S*\s+HTTP\/\d|^\s*HTTP\/\d\.\d\s+\d{3}\b/im.test(src)) {
    return "HTTP";
  }
  if (
    /\b(?:4624|4625|4672|4688|4720|1102)\b/.test(src) ||
    /\b(?:LogonType|SubStatus|EventID|ALLOW|DENY|DENIED|BLOCKED|ACTION=)\b/i.test(src) ||
    /\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}\b/.test(src) ||
    /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}\s+\d{2}:\d{2}:\d{2}\b/.test(src) ||
    /^\s*\d{2}:\d{2}:\d{2}\s+/m.test(src)
  ) {
    return "LOG";
  }
  if (CLI_CMD_RE.test(src) || CLI_PIPE_RE.test(src) || /^\s*\$\s+\S/m.test(src)) {
    return "CLI";
  }
  if (!lang && PLAIN_TRACE_RE.test(src) && !CODE_SYNTAX_RE.test(src)) {
    return "TEXT";
  }
  return "CODE";
}

// Single-pass left-to-right tokenizer over raw unescaped text. Every unmatched
// slice and every matched token passes through escapeHtml(), preventing XSS
// and avoiding double-escaping or span attribute corruption.
const TOK_RE = new RegExp([
  "(?<comment>(?:^|(?<=\\s))#[^\\n]*)",
  "(?<time>\\b\\d{4}-\\d{2}-\\d{2}[T ]\\d{2}:\\d{2}:\\d{2}(?:\\.\\d+)?(?:Z|[+-]\\d{2}:?\\d{2})?\\b|\\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\\s+\\d{1,2}\\s+\\d{2}:\\d{2}:\\d{2}\\b|\\b\\d{2}\\/(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\\/\\d{4}:\\d{2}:\\d{2}:\\d{2}(?:\\s+[+-]\\d{4})?|\\b\\d{2}:\\d{2}:\\d{2}\\b)",
  "(?<netip>\\b(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)(?:\\.(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)){3}(?:\\/(?:3[0-2]|[12]?\\d))?(?::\\d{1,5})?\\b)",
  "(?<netport>\\b(?:(?:[sd]?port|dport|sport|spt|dpt)[=:]|(?:TCP|UDP)\\/)\\d{1,5}\\b)",
  "(?<alert>\\b(?:4625|1102)\\b|\\b(?:FAILED|FAIL|DENIED|DENY|BLOCKED|BLOCK|REJECTED|REJECT|ERROR|CRITICAL|UNAUTHORIZED|FORBIDDEN)\\b|(?<=[\\s\"=])(?:401|403|404|500|502|503)\\b)",
  "(?<evt>\\b(?:4624|4634|4648|4672|4688|4697|4698|4720|4722|4726|4728|4732|4740|4768|4769|4771|4776|5140|5145|7045)\\b)",
  "(?<ok>\\b(?:ALLOWED|ALLOW|PERMITTED|PERMIT|SUCCEEDED|SUCCESS|ACCEPTED|ACCEPT|OK)\\b|(?<=[\\s\"=])(?:200|201|204)\\b)",
  "(?<flag>(?:(?<=^)|(?<=[\\s(]))--?[A-Za-z][A-Za-z0-9_-]*)",
  "(?<cmd>\\b(?:grep|egrep|fgrep|awk|sed|cut|sort|uniq|ss|ip|dig|tcpdump|journalctl|iptables|nft|chmod|chown|umask|find|sudo|ssh|sshd|systemctl|curl|wget|nc|nmap|openssl|powershell(?:\\.exe)?|wmiprvse\\.exe|robocopy|diskpart|lsof|tail|head)\\b)",
].join("|"), "gim");

function tokenClass(groups) {
  if (!groups) return "";
  if (groups.comment !== undefined) return "tok-comment";
  if (groups.time !== undefined) return "tok-time";
  if (groups.netip !== undefined || groups.netport !== undefined || groups.evt !== undefined) return "tok-net";
  if (groups.alert !== undefined) return "tok-alert";
  if (groups.ok !== undefined) return "tok-ok";
  if (groups.flag !== undefined) return "tok-flag";
  if (groups.cmd !== undefined) return "tok-cmd";
  return "";
}

export function highlightCodeText(rawText) {
  const src = String(rawText ?? "");
  if (!src) return "";
  let out = "";
  let last = 0;
  TOK_RE.lastIndex = 0;
  let m;
  while ((m = TOK_RE.exec(src))) {
    if (m.index > last) out += escapeHtml(src.slice(last, m.index));
    const cls = tokenClass(m.groups);
    const tok = escapeHtml(m[0]);
    out += cls ? `<span class="${cls}">${tok}</span>` : tok;
    last = m.index + m[0].length;
    if (m[0].length === 0) TOK_RE.lastIndex += 1;
  }
  if (last < src.length) out += escapeHtml(src.slice(last));
  return out;
}

const rawCodeMap = new WeakMap();
const copyTimerMap = new WeakMap();

async function copyPlainText(text) {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall through to textarea fallback */ }
  if (typeof document === "undefined") return false;
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return Boolean(ok);
  } catch {
    return false;
  }
}

/** Upgrade topic <pre><code> blocks into semantic terminal cards with Copy controls. */
export function enhanceCodeBlocks(root) {
  if (!root || typeof root.querySelectorAll !== "function" || typeof document === "undefined") return 0;
  let enhanced = 0;
  for (const pre of [...root.querySelectorAll("pre")]) {
    if (pre.dataset.kcTerm === "1") continue;
    const code = pre.querySelector(":scope > code");
    if (!code) continue;
    const raw = code.textContent || "";
    const badge = detectCodeBadge(raw, code.className || "");

    const wrap = document.createElement("div");
    wrap.className = `kc-term kc-term-${badge.toLowerCase()}`;
    const head = document.createElement("div");
    head.className = "kc-term-head";

    const badgeEl = document.createElement("span");
    badgeEl.className = "kc-term-badge";
    badgeEl.textContent = badge;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "kc-term-copy";
    btn.textContent = "Copy";
    btn.setAttribute("aria-label", `Copy ${badge.toLowerCase()} snippet`);

    const status = document.createElement("span");
    status.className = "kc-term-status visually-hidden";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");

    rawCodeMap.set(btn, raw);
    btn.addEventListener("click", async () => {
      const payload = rawCodeMap.get(btn) ?? raw;
      const ok = await copyPlainText(payload);
      clearTimeout(copyTimerMap.get(btn));
      btn.textContent = ok ? "Copied" : "Copy failed";
      btn.classList.toggle("is-copied", ok);
      status.textContent = ok ? "Snippet copied to clipboard" : "Could not copy snippet";
      const t = setTimeout(() => {
        btn.textContent = "Copy";
        btn.classList.remove("is-copied");
        status.textContent = "";
      }, 1800);
      copyTimerMap.set(btn, t);
    });

    head.append(badgeEl, btn, status);
    code.innerHTML = highlightCodeText(raw);
    pre.dataset.kcTerm = "1";
    pre.setAttribute("role", "region");
    pre.setAttribute("aria-label", `${badge} snippet`);
    if (pre.scrollWidth > pre.clientWidth + 2) pre.setAttribute("tabindex", "0");

    const parent = pre.parentNode;
    if (parent) {
      parent.insertBefore(wrap, pre);
      wrap.append(head, pre);
    }
    enhanced += 1;
  }
  return enhanced;
}

// === Reading Progress Bar & Scrollable Table Shadows ========================

export function computeScrollProgress(scrollTop, scrollHeight, clientHeight) {
  const max = Number(scrollHeight) - Number(clientHeight);
  if (!Number.isFinite(max) || max <= 1) return 0;
  const p = Number(scrollTop) / max;
  if (!Number.isFinite(p) || p <= 0) return 0;
  if (p >= 1) return 1;
  return p;
}

export function wireReadingProgress({ panelEl, barEl, isVisible }) {
  const fill = barEl?.querySelector(".reading-progress-fill") || null;
  let raf = 0;

  const paint = () => {
    raf = 0;
    if (!barEl || !fill || !panelEl) return;
    const show = typeof isVisible === "function" ? Boolean(isVisible()) : true;
    barEl.hidden = !show;
    if (!show) {
      fill.style.transform = "scaleX(0)";
      return;
    }
    const p = computeScrollProgress(panelEl.scrollTop, panelEl.scrollHeight, panelEl.clientHeight);
    fill.style.transform = `scaleX(${p.toFixed(4)})`;
  };

  const schedule = () => {
    if (raf) return;
    if (typeof requestAnimationFrame === "function") raf = requestAnimationFrame(paint);
    else paint();
  };

  panelEl?.addEventListener("scroll", schedule, { passive: true });
  return { update: schedule };
}

export function syncTableScrollShadows(wrap) {
  if (!wrap || !wrap.classList) return;
  const update = () => {
    const canLeft = wrap.scrollLeft > 2;
    const canRight = wrap.scrollLeft + wrap.clientWidth < wrap.scrollWidth - 2;
    wrap.classList.toggle("is-scroll-left", canLeft);
    wrap.classList.toggle("is-scroll-right", canRight);
  };
  update();
  if (wrap.dataset && wrap.dataset.kcScrollWired !== "1" && typeof wrap.addEventListener === "function") {
    wrap.dataset.kcScrollWired = "1";
    let raf = 0;
    wrap.addEventListener("scroll", () => {
      if (raf) return;
      if (typeof requestAnimationFrame === "function") {
        raf = requestAnimationFrame(() => {
          raf = 0;
          update();
        });
      } else {
        update();
      }
    }, { passive: true });
  }
}
