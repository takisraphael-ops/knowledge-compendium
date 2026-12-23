import { check } from "./harness.mjs";
import { TRAY, gradePuzzle, parsePuzzle, puzzleDistractors, renderPuzzleBlock, solvedPlacement, splitPuzzleSource, trayOrder } from "../js/puzzle.js";
import { renderNotes } from "../js/notes.js";

export async function runPuzzle() {
  // --- :::puzzle drag-and-drop block ---
  {
    const slotsSrc = JSON.stringify({
      title: "Map", mode: "slots",
      tiles: [{ id: "fw", text: "Firewall" }, { id: "ids", text: "IDS" }, { id: "web", text: "Web server" }, { id: "siem", text: "SIEM" }],
      slots: [{ id: "a", label: "Edge", x: 10, y: 10, w: 100, h: 40 }, { id: "b", label: "Tap", x: 10, y: 80, w: 100, h: 40 }, { id: "c", label: "DMZ", x: 200, y: 10, w: 100, h: 40 }],
      answer: { a: "fw", b: ["ids"], c: "web" },
      explain: { b: "Passive, off a SPAN port." },
    });
    const svg = '<svg viewBox="0 0 400 200" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="0" width="400" height="200" fill="#fff"/></svg>';
    const p1 = parsePuzzle(`${slotsSrc}\n${svg}`);
    check("puzzle parses slots mode with a raw svg line", p1.ok && p1.puzzle.mode === "slots" && p1.puzzle.viewBox.join() === "0,0,400,200" && p1.puzzle.slots.length === 3);
    check("puzzle split keeps json and svg apart", splitPuzzleSource(`{"a":1}\n<svg viewBox="0 0 1 1"></svg>`).svg.startsWith("<svg") && splitPuzzleSource(`{"a":1}`).svg === "" && splitPuzzleSource(`{"a":1}`).narrowSvg === "");
    const two = splitPuzzleSource(`{"a":1}\n<svg viewBox="0 0 1 1"></svg>\n<svg viewBox="0 0 2 2"></svg>`);
    check("puzzle split pulls a second raw svg as the narrow map", two.svg.includes("0 0 1 1") && two.narrowSvg.includes("0 0 2 2"));
    check("puzzle distractor detected", p1.ok && puzzleDistractors(p1.puzzle).join() === "siem");
    if (p1.ok) {
      const pz = p1.puzzle;
      const empty = gradePuzzle(pz, {});
      check("puzzle empty placement scores 0", empty.score === 0 && empty.total === 3 && !empty.solved);
      const partial = gradePuzzle(pz, { fw: "a", siem: "b", web: "c", ids: TRAY });
      check("puzzle grades per slot", partial.score === 2 && partial.items.find((x) => x.key === "b").correct === false && partial.items.find((x) => x.key === "b").explain === "Passive, off a SPAN port.");
      const solved = gradePuzzle(pz, solvedPlacement(pz));
      check("puzzle solved placement is full marks", solved.solved && solved.score === 3);
      const html = renderPuzzleBlock(`${slotsSrc}\n${svg}`);
      check("puzzle renders map, anchors, tray and actions", html.includes('class="kc-puzzle kc-puzzle-mode-slots"') && html.includes("kc-puzzle-has-map") && !html.includes("kc-puzzle-has-narrow") && (html.match(/class="kc-puzzle-anchor"/g) || []).length === 3 && html.includes('data-drop="__tray"') && html.includes('data-pz-act="check"') && html.includes('data-pz-act="reset"') && html.includes('data-pz-act="answer"') && html.includes("left:2.500%"));
      check("puzzle renders through renderNotes", renderNotes(`Before\n\n:::puzzle\n${slotsSrc}\n${svg}\n:::\n\nAfter`).includes("kc-puzzle-has-map") && renderNotes(`:::puzzle\n${slotsSrc}\n:::\nAfter`).includes("<p>After</p>"));
    }
    const listSrc = JSON.stringify({ mode: "slots", tiles: ["22", "443"], slots: [{ id: "ssh", label: "SSH" }, { id: "https", label: "HTTPS" }], answer: { ssh: "22", https: "443" } });
    const p2 = parsePuzzle(listSrc);
    check("puzzle slots without svg become a labelled list", p2.ok && !renderPuzzleBlock(listSrc).includes("kc-puzzle-has-map") && renderPuzzleBlock(listSrc).includes("kc-puzzle-slotlist"));

    const orderSrc = JSON.stringify({ title: "IR", mode: "order", tiles: [{ id: "p", text: "Preparation" }, { id: "d", text: "Detection" }, { id: "c", text: "Containment" }], answer: ["p", "d", "c"] });
    const p3 = parsePuzzle(orderSrc);
    check("puzzle order mode makes numbered positions", p3.ok && p3.puzzle.slots.map((s) => s.id).join() === "@1,@2,@3");
    if (p3.ok) {
      check("puzzle order grading per position", gradePuzzle(p3.puzzle, { p: "@1", d: "@3", c: "@2" }).score === 1 && gradePuzzle(p3.puzzle, solvedPlacement(p3.puzzle)).solved);
      check("puzzle tray order is shuffled and stable", trayOrder(p3.puzzle).join() !== "p,d,c" && trayOrder(p3.puzzle).join() === trayOrder(p3.puzzle).join() && trayOrder(p3.puzzle).length === 3);
    }

    const sortSrc = JSON.stringify({ mode: "sort", buckets: [{ id: "t", label: "Technical" }, { id: "p", label: "Physical" }], tiles: [{ id: "fw", text: "Firewall" }, { id: "lock", text: "Lock" }, { id: "x", text: "Spare" }], answer: { t: ["fw"], p: ["lock"] } });
    const p4 = parsePuzzle(sortSrc);
    check("puzzle sort mode parses buckets", p4.ok && p4.puzzle.buckets.length === 2 && p4.puzzle.answer.fw === "t");
    if (p4.ok) {
      const g = gradePuzzle(p4.puzzle, { fw: "t", lock: "t", x: "p" });
      check("puzzle sort grades per tile and flags stray distractors", g.score === 1 && g.total === 2 && g.stray.join() === "x" && !g.solved);
      check("puzzle sort solved", gradePuzzle(p4.puzzle, { fw: "t", lock: "p" }).solved);
      check("puzzle sort renders buckets", renderPuzzleBlock(sortSrc).includes("kc-puzzle-bucket") && (renderPuzzleBlock(sortSrc).match(/class="kc-puzzle-bucket"/g) || []).length === 2);
    }

    const bad = [
      ["{not json", "not valid"],
      ["", "empty"],
      ["[1,2]", "JSON object"],
      [JSON.stringify({ mode: "jigsaw", tiles: ["a", "b"] }), "mode"],
      [JSON.stringify({ mode: "order", tiles: ["a"], answer: ["a"] }), "at least 2"],
      [JSON.stringify({ mode: "order", tiles: ["a", "b"], answer: ["a", "zz"] }), "unknown tile"],
      [JSON.stringify({ mode: "slots", tiles: ["a", "b"], slots: [{ id: "s1", label: "S" }], answer: { s1: "nope" } }), "unknown tile"],
      [JSON.stringify({ mode: "slots", tiles: ["a", "a"], slots: [{ id: "s1", label: "S" }], answer: { s1: "a" } }), "used twice"],
      [JSON.stringify({ mode: "slots", tiles: ["a", "b"], slots: [{ id: "s1" }], answer: { s1: "a" } }), "label"],
      [`${JSON.stringify({ mode: "slots", tiles: ["a", "b"], slots: [{ id: "s1", label: "S" }], answer: { s1: "a" } })}\n<svg viewBox="0 0 10 10"></svg>`, "x, y, w and h"],
      [JSON.stringify({ mode: "sort", tiles: ["a", "b"], buckets: [{ id: "b1", label: "B" }, { id: "b2", label: "C" }], answer: { b1: ["a"], b2: ["a"] } }), "two buckets"],
      [JSON.stringify({ mode: "order", tiles: [{ id: "<x>", text: "A" }, "b"], answer: ["b"] }), "id"],
    ];
    for (const [src, needle] of bad) {
      const r = parsePuzzle(src);
      const html = renderPuzzleBlock(src);
      check(`puzzle malformed input -> error box (${needle})`, !r.ok && r.error.includes(needle) && html.startsWith('<div class="kc-puzzle-error"') && !html.includes("<figure"));
    }
    check("puzzle never throws on junk", (() => { try { return [null, undefined, 42, {}, "}}}", ":::"].every((v) => typeof renderPuzzleBlock(v) === "string"); } catch { return false; } })());
    check("malformed puzzle does not swallow the rest of the note", renderNotes(":::puzzle\n{oops\n:::\nStill here").includes("<p>Still here</p>") && renderNotes(":::puzzle\n{oops\n:::\nStill here").includes("kc-puzzle-error"));

    const evil = JSON.stringify({
      title: "<img src=x onerror=alert(1)>", prompt: "<script>alert(2)</script>", mode: "order",
      tiles: [{ id: "a", text: '"><svg onload=alert(3)>' }, { id: "b", text: "B & C" }], answer: ["a", "b"],
      explain: { a: "<b>bold</b>" },
    });
    const evilHtml = renderPuzzleBlock(evil);
    check("puzzle escapes title, prompt and tile text", !evilHtml.includes("<img") && !evilHtml.includes("<script") && !evilHtml.includes("<svg onload") && evilHtml.includes("&lt;img src=x onerror=alert(1)&gt;") && evilHtml.includes("B &amp; C"));
    const slashPuzzle = JSON.stringify({
      title: "Slash wrap", prompt: "Sort", mode: "order",
      tiles: [{ id: "a", text: "Accidental/unintentional" }, { id: "b", text: "Espionage" }],
      answer: ["a", "b"],
    });
    check("puzzle offers a wrap break after a slash in a tile label", renderPuzzleBlock(slashPuzzle).includes("Accidental/<wbr>unintentional") && !renderPuzzleBlock(slashPuzzle).includes("Accidental/unintentional</button>"));
    check("puzzle state attribute is entity-escaped JSON", (() => {
      const m = evilHtml.match(/data-kc-puzzle="([^"]*)"/);
      if (!m) return false;
      const decoded = m[1].replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
      try { return JSON.parse(decoded).tiles[0].text === '"><svg onload=alert(3)>'; } catch { return false; }
    })());
    const evilSvg = `${JSON.stringify({ mode: "slots", tiles: ["a", "b"], slots: [{ id: "s1", x: 0, y: 0, w: 5, h: 5 }], answer: { s1: "a" } })}\n<svg viewBox="0 0 10 10" onload="alert(1)"><script>alert(1)</script></svg>`;
    check("puzzle drops an unsafe svg when no DOM sanitiser is available", parsePuzzle(evilSvg).ok && !renderPuzzleBlock(evilSvg).includes("alert(1)") && !renderPuzzleBlock(evilSvg).includes("<script"));
    check("puzzle ids with quotes are rejected", !parsePuzzle(JSON.stringify({ mode: "order", tiles: [{ id: 'a" onclick="x', text: "A" }, "b"], answer: ["b", 'a" onclick="x'] })).ok);

    const narrowSlots = { slots: [{ id: "a", x: 5, y: 8, w: 90, h: 30 }, { id: "b", x: 5, y: 50, w: 90, h: 30 }, { id: "c", x: 5, y: 92, w: 90, h: 30 }] };
    const narrowSvg = '<svg viewBox="0 0 300 160" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="0" width="300" height="160" fill="#eee"/></svg>';
    const pN = parsePuzzle(JSON.stringify({ ...JSON.parse(slotsSrc), svg, narrow: { ...narrowSlots, svg: narrowSvg } }));
    check("puzzle parses a narrow map from narrow.svg + narrow.slots", pN.ok && pN.puzzle.narrow && pN.puzzle.narrow.viewBox.join() === "0,0,300,160" && pN.puzzle.narrow.slots.map((sl) => sl.id).join() === "a,b,c" && pN.puzzle.narrow.slots[0].x === 5);
    const rawNarrow = parsePuzzle(`${JSON.stringify({ ...JSON.parse(slotsSrc), narrow: narrowSlots })}\n${svg}\n${narrowSvg}`);
    check("puzzle parses a narrow map from a second raw svg line", rawNarrow.ok && rawNarrow.puzzle.narrow && rawNarrow.puzzle.narrow.svg.includes("0 0 300 160"));
    const rawWins = parsePuzzle(`${JSON.stringify({ ...JSON.parse(slotsSrc), narrow: { ...narrowSlots, svg: '<svg viewBox="0 0 9 9"></svg>' } })}\n${svg}\n${narrowSvg}`);
    check("a raw second svg wins over narrow.svg", rawWins.ok && rawWins.puzzle.narrow.svg.includes("0 0 300 160") && !rawWins.puzzle.narrow.svg.includes("0 0 9 9"));
    const narrowHtml = renderPuzzleBlock(`${JSON.stringify({ ...JSON.parse(slotsSrc), narrow: narrowSlots })}\n${svg}\n${narrowSvg}`);
    check(
      "puzzle with a narrow map renders both drawings and keeps the fallback list in the DOM",
      narrowHtml.includes("kc-puzzle-has-narrow") && narrowHtml.includes("kc-puzzle-map-wide") && narrowHtml.includes("kc-puzzle-map-narrow") && (narrowHtml.match(/class="kc-puzzle-anchor"/g) || []).length === 6 && narrowHtml.includes("kc-puzzle-slotlist") && narrowHtml.includes("kc-puzzle-wide") && narrowHtml.includes("kc-puzzle-narrow")
    );
    const wideOnlyHtml = renderPuzzleBlock(`${slotsSrc}\n${svg}`);
    check("puzzle without a narrow map keeps the current fallback markup", !wideOnlyHtml.includes("kc-puzzle-has-narrow") && wideOnlyHtml.includes("kc-puzzle-slotlist") && wideOnlyHtml.includes("kc-puzzle-map-wide"));
    const missingSlots = parsePuzzle(`${JSON.stringify({ ...JSON.parse(slotsSrc), narrow: { svg: narrowSvg } })}\n${svg}`);
    check("narrow svg without narrow.slots is an error", !missingSlots.ok && /narrow\.slots/.test(missingSlots.error));
    const missingSvg = parsePuzzle(`${JSON.stringify({ ...JSON.parse(slotsSrc), narrow: narrowSlots })}\n${svg}`);
    check("narrow.slots without an svg is an error", !missingSvg.ok && /second <svg>|narrow\.svg/.test(missingSvg.error));
    const unknownNarrow = parsePuzzle(`${JSON.stringify({ ...JSON.parse(slotsSrc), narrow: { slots: [...narrowSlots.slots, { id: "nope", x: 1, y: 1, w: 2, h: 2 }] } })}\n${svg}\n${narrowSvg}`);
    check("unknown id in narrow.slots is an error", !unknownNarrow.ok && unknownNarrow.error.includes("unknown slot"));
    const missingId = parsePuzzle(`${JSON.stringify({ ...JSON.parse(slotsSrc), narrow: { slots: narrowSlots.slots.slice(0, 2) } })}\n${svg}\n${narrowSvg}`);
    check("narrow.slots must cover every slot", !missingId.ok && missingId.error.includes("missing slot"));
    const evilNarrow = `${JSON.stringify({ ...JSON.parse(slotsSrc), narrow: narrowSlots })}\n${svg}\n<svg viewBox="0 0 300 160" onload="alert(9)"><script>alert(9)</script></svg>`;
    check("narrow svg is sanitised the same way as the wide svg", parsePuzzle(evilNarrow).ok && !renderPuzzleBlock(evilNarrow).includes("alert(9)") && !renderPuzzleBlock(evilNarrow).includes("<script"));
  }

}
