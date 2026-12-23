import { check } from "./harness.mjs";
import { performance } from "node:perf_hooks";
import { buildProgressBundle, mergeProgress, sanitizeAttempt } from "../js/progress.js";
import { FEW_HITS, closeWords, createSearchIndex, editDistance, nodeIdFromCardId, patchSearchNote, plainTextForSearch, searchTopics, searchVocab, stripLinkTargets } from "../js/search.js";
import { highlightTitle } from "../js/notes.js";
import { mockTopicTotals, weakestObjectives } from "../js/readiness.js";

export async function runSearch() {
  function searchFixture(nodes, notes) {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    return createSearchIndex({ byId, order: nodes.map((node) => node.id) }, notes || {});
  }

  const ranked = searchFixture([
    { id: "body", title: "Cables", summary: "the alpha token is here in the summary" },
    { id: "note", title: "Switches", summary: "layer two" },
    { id: "contains", title: "The alpha protocol", summary: "unrelated" },
    { id: "prefix", title: "alpha routing", summary: "unrelated" },
    { id: "exact", title: "alpha", summary: "unrelated" },
  ], { note: { text: "remember alpha for the exam", updatedAt: 5 } });
  const alphaHits = searchTopics(ranked, { query: "alpha" });
  check("search ranks title, then note, then body", alphaHits.map((hit) => hit.id).join() === "exact,prefix,contains,note,body");
  check(
    "search snippet and My note flag come from the personal note",
    alphaHits.find((hit) => hit.id === "note").field === "note" &&
    alphaHits.find((hit) => hit.id === "note").noteMatch === true &&
    alphaHits.find((hit) => hit.id === "note").snippet.match.toLowerCase() === "alpha"
  );
  check(
    "search snippet comes from body text when the title misses",
    alphaHits.find((hit) => hit.id === "body").field === "body" &&
    alphaHits.find((hit) => hit.id === "body").noteMatch === false &&
    alphaHits.find((hit) => hit.id === "body").snippet.match.toLowerCase() === "alpha" &&
    alphaHits.find((hit) => hit.id === "exact").field === "title" &&
    !alphaHits.find((hit) => hit.id === "exact").snippet
  );
  const titledNote = searchTopics(searchFixture(
    [{ id: "t", title: "alpha", summary: "x" }],
    { t: { text: "alpha in my note", updatedAt: 1 } }
  ), { query: "alpha" })[0];
  check(
    "title match still flags a personal-note hit",
    titledNote.field === "title" && titledNote.rank === 0 && titledNote.noteMatch === true && titledNote.snippet.match.toLowerCase() === "alpha"
  );
  const fieldHits = searchTopics(searchFixture([
    { id: "tidy", title: "One", summary: "", tidy: "tidied zephyr wording" },
    { id: "exp", title: "Two", summary: "", expanded: "expanded zephyr layer" },
    { id: "mfa", title: "Login", summary: "", keyTerms: [{ term: "MFA", def: "two different factor types" }] },
  ]), { query: "zephyr" });
  check("search matches tidy and expanded text", fieldHits.map((hit) => hit.id).sort().join() === "exp,tidy" && fieldHits.every((hit) => hit.snippet.match.toLowerCase() === "zephyr"));
  check("search matches key terms", searchTopics(searchFixture([
    { id: "mfa", title: "Login", summary: "", keyTerms: [{ term: "MFA", def: "two different factor types" }] },
  ]), { query: "factor types" })[0].id === "mfa");
  const live = searchFixture([{ id: "n", title: "Plain", summary: "nothing" }], {});
  check("search misses a note until it is patched", searchTopics(live, { query: "scratchpad" }).length === 0);
  patchSearchNote(live, "n", "my scratchpad idea", 4);
  const patched = searchTopics(live, { query: "scratchpad" });
  check("patched My note is searchable", patched.length === 1 && patched[0].noteMatch && patched[0].field === "note");
  patchSearchNote(live, "n", "   ", 5);
  check("clearing My note drops it from the note filter", searchTopics(live, { filter: "note" }).length === 0);
  check("edit distance counts a swap as one edit", editDistance("kerbros", "kerberos") === 1 && editDistance("ipsek", "ipsec") === 1 && editDistance("form", "from") === 1 && editDistance("radius", "radius") === 0 && editDistance("abcdef", "uvwxyz", 2) === 3);
  const typo = searchFixture([
    { id: "kerb", title: "Kerberos", summary: "tickets from the KDC" },
    { id: "ad", title: "Active Directory", summary: "uses kerberos tickets and LDAP" },
    { id: "ipsec", title: "IPsec", summary: "tunnel mode" },
    { id: "rad", title: "RADIUS", summary: "AAA over UDP" },
    { id: "mfa", title: "Login", summary: "multi-factor authentication adds a second factor" },
    { id: "mfa2", title: "MFA", summary: "something you have" },
  ]);
  check("close words skip short words and keep the closest", closeWords(searchVocab(typo), "kerbros").join() === "kerberos" && closeWords(searchVocab(typo), "kdx").length === 0);
  const kerbHits = searchTopics(typo, { query: "kerbros" });
  check("typo search finds kerberos topics and says what it used", kerbHits.map((h) => h.id).join() === "kerb,ad" && kerbHits.every((h) => h.alt === "kerberos" && h.via === "fuzzy") && kerbHits.alternatives[0].query === "kerberos");
  check("typo search fixes ipsek and radus", searchTopics(typo, { query: "ipsek" })[0]?.id === "ipsec" && searchTopics(typo, { query: "radus" })[0]?.id === "rad");
  check("typo search highlights the corrected word in the snippet", kerbHits[1].snippet?.match.toLowerCase() === "kerberos");
  const exactFirst = searchTopics(typo, { query: "kerberos" });
  check("exact hits keep their order and get no extras", exactFirst.map((h) => h.id).join() === "kerb,ad" && !exactFirst.alternatives && exactFirst.every((h) => !h.alt));
  const mfaHits = searchTopics(typo, { query: "mfa", expandAbbr: (q) => (q.toLowerCase() === "mfa" ? ["Multi-Factor Authentication"] : []) });
  check("acronym expansion adds topics after the exact ones", mfaHits.map((h) => h.id).join() === "mfa2,mfa" && !mfaHits[0].alt && mfaHits[1].via === "abbr" && mfaHits[1].rank > mfaHits[0].rank);
  const many = searchFixture(Array.from({ length: FEW_HITS }, (_, i) => ({ id: `k${i}`, title: `kerbro note ${i}`, summary: "" })).concat([{ id: "real", title: "Kerberos", summary: "" }]));
  check("no fuzzy extras once there are enough exact hits", searchTopics(many, { query: "kerbro" }).every((h) => !h.alt));
  const wkReport = { domains: [
    { objectives: [
      { id: "1.1", started: true, readiness: 40, tier: "needs-work", domainWeight: 12 },
      { id: "1.2", started: false, readiness: null, tier: "unstarted", domainWeight: 12 },
      { id: "1.3", started: true, readiness: 90, tier: "ready", domainWeight: 12 },
    ] },
    { objectives: [
      { id: "2.1", started: true, readiness: 40, tier: "needs-work", domainWeight: 22 },
      { id: "2.2", started: true, readiness: 10, tier: "needs-work", domainWeight: 22 },
    ] },
  ] };
  check("weakest objectives: started, not ready, lowest first, heavier domain on a tie", weakestObjectives(wkReport, 5).map((o) => o.id).join() === "2.2,2.1,1.1" && weakestObjectives(wkReport, 2).length === 2 && weakestObjectives(null).length === 0);
  const oldAttempt = { id: "m-old", date: "2026-11-01T10:00:00Z", examVersion: "801", total: 10, correct: 7, domains: [{ id: "1", label: "General", total: 10, correct: 7 }] };
  const newAttempt = { ...oldAttempt, id: "m-new", date: "2026-12-01T10:00:00Z", topics: [{ id: "c7", correct: 0, total: 2 }, { id: "c9", correct: 3, total: 3 }, { id: "", total: 1 }, { id: "bad", correct: 9, total: 0 }] };
  check("mock attempt without topics stays valid and gains no field", sanitizeAttempt(oldAttempt) && !("topics" in sanitizeAttempt(oldAttempt)));
  check("mock attempt keeps clean per-topic rows", JSON.stringify(sanitizeAttempt(newAttempt).topics) === JSON.stringify([{ id: "c7", correct: 0, total: 2 }, { id: "c9", correct: 3, total: 3 }]));
  const mergedHist = mergeProgress({ mockHistory: [oldAttempt] }, buildProgressBundle({ mockHistory: [newAttempt] })).mockHistory;
  check("export/import merge carries mock topics and old attempts", mergedHist.length === 2 && mergedHist.find((a) => a.id === "m-new").topics.length === 2 && !mergedHist.find((a) => a.id === "m-old").topics);
  const tt = mockTopicTotals([sanitizeAttempt(newAttempt), sanitizeAttempt({ ...newAttempt, id: "m-701", examVersion: "701" }), sanitizeAttempt(oldAttempt)], "801");
  check("mock topic totals add up per exam version", tt.get("c7").total === 2 && tt.get("c7").correct === 0 && tt.get("c9").total === 3 && tt.size === 2);
  const wkMock = { domains: [{ objectives: [
    { id: "1.1", started: true, readiness: 60, tier: "building", domainWeight: 12, mockCorrect: 0, mockTotal: 0 },
    { id: "1.2", started: false, readiness: null, tier: "unstarted", domainWeight: 12, mockCorrect: 1, mockTotal: 4 },
    { id: "1.3", started: true, readiness: 90, tier: "ready", domainWeight: 12, mockCorrect: 0, mockTotal: 2 },
    { id: "1.4", started: true, readiness: 90, tier: "ready", domainWeight: 12, mockCorrect: 2, mockTotal: 2 },
  ] }] };
  check("weakest objectives use per-topic mock misses", weakestObjectives(wkMock, 5).map((o) => o.id).join() === "1.2,1.3,1.1");
  check("link targets are dropped but titles and typed URLs stay", stripLinkTargets("See also: [Excitotoxicity](https://x.io/kc/#bio16), [Re](#c7)") === "See also: [Excitotoxicity], [Re]" && stripLinkTargets("Secure Web: https:// padlock") === "Secure Web: https:// padlock");
  const linky = searchFixture([{ id: "l", title: "Cells", summary: "", expanded: "**Sources:** [NIST SP 800-63](https://pages.nist.gov/800-63-3/)" }]);
  check("search ignores URL text in links but finds the link title", searchTopics(linky, { query: "pages.nist" }).length === 0 && searchTopics(linky, { query: "sp 800-63" }).length === 1);
  const tokens = searchFixture([{ id: "a", title: "Ports", summary: "the IP layer; zip files; ip." }, { id: "b", title: "Zip", summary: "ziplock" }]);
  check("acronym search still matches whole tokens only", searchTopics(tokens, { query: "IP" }).map((h) => h.id).join() === "a" && searchTopics(tokens, { query: "IP" })[0].snippet.match === "IP");
  const filt = searchFixture([
    { id: "a", title: "Alpha", summary: "one" },
    { id: "b", title: "Beta", summary: "two" },
    { id: "c", title: "Gamma", summary: "three" },
  ], { a: { text: "scratch", updatedAt: 2 }, c: { text: "later note", updatedAt: 9 } });
  check("empty query with All returns nothing", searchTopics(filt, { query: "" }).length === 0);
  check("Has note lists annotated topics newest first", searchTopics(filt, { filter: "note" }).map((hit) => hit.id).join() === "c,a");
  check("Bookmarked keeps bookmark order", searchTopics(filt, { filter: "bookmark", bookmarks: ["b", "a"] }).map((hit) => hit.id).join() === "b,a");
  check("Due lists only due topics", searchTopics(filt, { filter: "due", dueIds: ["c"] }).map((hit) => hit.id).join() === "c");
  check("Has note still requires the query", searchTopics(filt, { filter: "note", query: "beta" }).length === 0 && searchTopics(filt, { filter: "note", query: "alpha" }).map((hit) => hit.id).join() === "a");
  check("Bookmarked query drops other titles", searchTopics(filt, { filter: "bookmark", bookmarks: ["b"], query: "alpha" }).length === 0);
  check(
    "doc filter narrows search",
    searchTopics(searchFixture([{ id: "keep", title: "Alpha keep" }, { id: "drop", title: "Alpha drop" }]), { query: "alpha", docKeep: new Set(["keep"]) }).map((hit) => hit.id).join() === "keep"
  );
  const acr = searchFixture([
    { id: "acids", title: "Acids", summary: "chemistry" },
    { id: "ids", title: "IDS", summary: "intrusion" },
    { id: "mac", title: "Machine", summary: "device" },
    { id: "addr", title: "MAC address", summary: "layer two" },
  ]);
  check("short queries match tokens, not substrings", searchTopics(acr, { query: "ids" }).map((hit) => hit.id).join() === "ids" && searchTopics(acr, { query: "mac" }).map((hit) => hit.id).join() === "addr");
  check(
    "card id maps back to a topic",
    nodeIdFromCardId("q:c48:1") === "c48" && nodeIdFromCardId("t:nrt-ospf:hello") === "nrt-ospf" && nodeIdFromCardId("k:c12") === "c12" && nodeIdFromCardId("nope") === ""
  );

  {
    const puzzleFence = [
      ":::puzzle",
      JSON.stringify({
        mode: "slots",
        title: "Oxbow practice map",
        prompt: "Place the zinnia tile on the path.",
        tiles: [{ id: "fw", text: "Quetzalcoatl-firewall" }, { id: "ids", text: "IDS" }],
        slots: [{ id: "zxqv-slot-json", label: "Notindexed-perimeter-zxqv", x: 10, y: 10, w: 80, h: 30 }],
        answer: { "zxqv-slot-json": "fw" },
        debrief: "not-indexed-debrief-zxqv",
      }, null, 2),
      '<svg viewBox="0 0 200 80" xmlns="http://www.w3.org/2000/svg"><title>zxqv-svg-marker</title><rect x="0" y="0" width="200" height="80" fill="#fff"/></svg>',
      ":::",
    ].join("\n");
    const diagramFence = [
      ":::diagram Heliodor energy plateau",
      '<svg class="kc-diagram-wide" viewBox="0 0 640 200" xmlns="http://www.w3.org/2000/svg"><title>zxqv-diagram-svg</title><path d="M0 0 L10 10" stroke="#000"/></svg>',
      '<svg class="kc-diagram-narrow" viewBox="0 0 300 180" xmlns="http://www.w3.org/2000/svg"><text>zxqv-diagram-svg</text></svg>',
      ":::",
    ].join("\n");
    const plain = plainTextForSearch(`Intro paragraph.\n\n${puzzleFence}\n\n${diagramFence}\n\nClosing words.`);
    check(
      "plainTextForSearch keeps title, prompt, tiles and the diagram caption",
      plain.includes("Oxbow practice map") && plain.includes("Place the zinnia tile on the path.") && plain.includes("Quetzalcoatl-firewall") && plain.includes("Heliodor energy plateau") && plain.includes("Intro paragraph") && plain.includes("Closing words")
    );
    check(
      "plainTextForSearch drops JSON keys, SVG markup and slot labels",
      !plain.includes("zxqv-slot-json") && !plain.includes("zxqv-svg-marker") && !plain.includes("zxqv-diagram-svg") && !plain.includes("Notindexed-perimeter-zxqv") && !plain.includes("not-indexed-debrief-zxqv") && !plain.includes("viewBox") && !plain.includes("kc-diagram-wide") && !plain.includes("<svg") && !/"mode"/.test(plain)
    );
    const idx = searchFixture([
      { id: "pz", title: "Network path", expanded: puzzleFence },
      { id: "dg", title: "Energy", expanded: diagramFence },
      { id: "ok", title: "Other", summary: "unrelated" },
    ]);
    const tileHit = searchTopics(idx, { query: "Quetzalcoatl-firewall" });
    const titleHit = searchTopics(idx, { query: "Oxbow practice" });
    const promptHit = searchTopics(idx, { query: "zinnia" });
    const capHit = searchTopics(idx, { query: "Heliodor energy" });
    check(
      "search matches puzzle title, prompt and tile text",
      tileHit.length === 1 && tileHit[0].id === "pz" && titleHit.length === 1 && titleHit[0].id === "pz" && promptHit.length === 1 && promptHit[0].id === "pz"
    );
    check("search matches a diagram caption", capHit.length === 1 && capHit[0].id === "dg");
    check(
      "search does not match puzzle JSON, SVG or slot labels",
      searchTopics(idx, { query: "zxqv-slot-json" }).length === 0 &&
      searchTopics(idx, { query: "zxqv-svg-marker" }).length === 0 &&
      searchTopics(idx, { query: "viewBox" }).length === 0 &&
      searchTopics(idx, { query: "Notindexed-perimeter-zxqv" }).length === 0 &&
      searchTopics(idx, { query: "not-indexed-debrief-zxqv" }).length === 0 &&
      searchTopics(idx, { query: "kc-diagram-wide" }).length === 0 &&
      searchTopics(idx, { query: "zxqv-diagram-svg" }).length === 0
    );
    const snip = promptHit[0].snippet;
    const snipText = `${snip.before}${snip.match}${snip.after}`;
    check(
      "search snippets do not show JSON or SVG",
      snip.match.toLowerCase() === "zinnia" && !snipText.includes("{") && !snipText.includes("viewBox") && !snipText.includes("<svg") && !snipText.includes('"mode"')
    );
    const broken = searchFixture([{ id: "bad", title: "Broken", expanded: ":::puzzle\n{\"zxqv-broken-key\": true, \"tiles\": [\n:::\n" }]);
    check("malformed puzzle JSON is not searchable", searchTopics(broken, { query: "zxqv-broken-key" }).length === 0);
    const noteIdx = searchFixture([{ id: "n", title: "Plain", summary: "nothing" }], { n: { text: puzzleFence, updatedAt: 1 } });
    check(
      "personal notes also strip puzzle fences",
      searchTopics(noteIdx, { query: "Quetzalcoatl-firewall" }).length === 1 &&
      searchTopics(noteIdx, { query: "zxqv-slot-json" }).length === 0
    );
    const liveNote = searchFixture([{ id: "n", title: "Plain", summary: "nothing" }], {});
    patchSearchNote(liveNote, "n", puzzleFence, 2);
    check(
      "patched personal notes also strip puzzle fences",
      searchTopics(liveNote, { query: "Quetzalcoatl-firewall" }).length === 1 &&
      searchTopics(liveNote, { query: "zxqv-slot-json" }).length === 0
    );
  }

  const corpus = [];
  for (let i = 0; i < 2400; i++) {
    corpus.push({
      id: `n${i}`,
      title: `Topic ${i} signal`,
      summary: `Summary ${i} about packets and routing`,
      text: `${"body ".repeat(30)}${i === 1234 ? "unique-zephyr-token" : "plain"}`,
      expanded: `Expanded ${i} explanation of the control plane`,
    });
  }
  const corpusIndex = searchFixture(corpus, { n50: { text: "personal annotation zephyr-note", updatedAt: 1 } });
  searchTopics(corpusIndex, { query: "signal" });
  const samples = [];
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    searchTopics(corpusIndex, { query: "signal" });
    samples.push(performance.now() - t0);
  }
  samples.sort((a, b) => a - b);
  const zephyr = searchTopics(corpusIndex, { query: "unique-zephyr-token" });
  const noted = searchTopics(corpusIndex, { query: "zephyr-note" });
  check(
    `search 2400 nodes in ${samples[0].toFixed(1)}ms`,
    zephyr.length === 1 && zephyr[0].id === "n1234" && noted.length === 1 && noted[0].noteMatch && samples[0] < 20
  );

}
export async function runHighlight() {
  // --- search title highlighting ----------------------------------------------
  check("highlight marks a plain match", highlightTitle("Firewall rules", "wall") === "Fire<mark>wall</mark> rules");
  check("highlight never lands inside an entity", highlightTitle("R&D budget", "am") === "R&amp;D budget" && highlightTitle('Say "hi"', "quo") === "Say &quot;hi&quot;");
  check("highlight matches queries with & < \"", highlightTitle("R&D", "r&") === "<mark>R&amp;</mark>D" && highlightTitle("a<b", "a<") === "<mark>a&lt;</mark>b");
  check("highlight escapes when the query is short", highlightTitle("<x>", "x") === "&lt;x&gt;");

}
