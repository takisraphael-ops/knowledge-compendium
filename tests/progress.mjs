import { check, memoryStorage, mockAttempt, srsCard } from "./harness.mjs";
import { deriveKey, randomBytes } from "../js/crypto.js";
import { BOOKMARKS_KEY, INBOX_KEY, LENS_CHOICE_KEY, MOCK_HISTORY_KEY, NOTES_KEY, addInboxItem, appendMockAttempt, buildProgressBundle, cleanId, collectProgress, encryptProgress, inboxToJson, inboxToMarkdown, mergeHistory, mergeInbox, mergeNotes, mergeProgress, normalizePrefs, pickMockQuestions, preferSrsCard, readProgressPayload, removeInboxItem, sanitizeInbox, sanitizeNotes, updateInboxItem, upsertNote, weakestDomain, weakestDomainFromHistory, writeProgress } from "../js/progress.js";
import { domainsForVersion, keyPointsCardId } from "../js/cards.js";
import { EXAM_STORAGE_KEY, sanitizeExamStore } from "../js/mcq.js";
import { sanitizePbqProgress } from "../js/pbq.js";
import { RECALL_MODE_KEY } from "../js/reader-content.js";
import { TEXT_SIZE_KEY } from "../js/reader-polish.js";
import { emptyStore, loadStore, review, saveStore } from "../js/schedule.js";
import { nodeIdFromCardId } from "../js/search.js";

export async function runProgress() {

  const kept = preferSrsCard(
    srsCard({ reps: 2, lapses: 1, last: 9000 }),
    srsCard({ reps: 1, lapses: 0, last: 1000 })
  );
  check("srs keeps more-reviewed card", kept.reps === 2 && kept.last === 9000);
  const newer = preferSrsCard(
    srsCard({ reps: 2, lapses: 1, last: 1000 }),
    srsCard({ reps: 3, lapses: 0, last: 4000, ease: 2.8 })
  );
  check("srs tie on reviews uses newer last", newer.last === 4000 && newer.ease === 2.8);

  const localBundle = buildProgressBundle({
    exportedAt: "2026-11-01T00:00:00.000Z",
    srs: {
      settings: { newPerDay: 20, scope: { branchIds: ["cyber"], sectionIds: [], domainIds: [], mode: "flashcards", examVersion: "801" } },
      cards: {
        "t:c1:alpha": srsCard({ reps: 1, lapses: 0, last: 5000 }),
        "t:c2:local": srsCard({ reps: 3, lapses: 0, last: 3000 }),
        [keyPointsCardId("c5")]: srsCard({ reps: 2, lapses: 0, last: 6000 }),
      },
    },
    mockHistory: [mockAttempt({ id: "old-mock", date: "2026-10-01T00:00:00.000Z" })],
    bookmarks: ["c1"],
    recent: [{ id: "c1", at: 10 }, { id: "c3", at: 4 }],
    exam: {
      version: 1,
      stats: { "mcq-001": { attempts: 1, correct: 0, lastCorrect: false, updatedAt: 10 } },
      history: [{ id: "ex-1", date: "2026-10-01T00:00:00.000Z", label: "Sprint", total: 15, correct: 12, rawPct: 80, scaled: 740, passed: false, topTrap: "Best vs Valid" }],
    },
    prefs: { theme: "light", examVersion: "801", lensId: "sy0-801", recallMode: false, textSize: "default" },
  });
  const incomingBundle = buildProgressBundle({
    exportedAt: "2026-11-20T00:00:00.000Z",
    srs: {
      settings: { newPerDay: 5, scope: { branchIds: [], sectionIds: [], domainIds: [], mode: "practice", examVersion: "701" } },
      cards: {
        "t:c1:alpha": srsCard({ reps: 4, lapses: 1, last: 1000, ease: 2.8 }),
        "q:c90:1": srsCard({ reps: 2, lapses: 0, last: 2000 }),
      },
    },
    mockHistory: [
      mockAttempt({ id: "old-mock", date: "2026-10-02T00:00:00.000Z", correct: 9 }),
      mockAttempt({ id: "new-mock", date: "2026-11-20T00:00:00.000Z", correct: 9, examVersion: "701" }),
    ],
    bookmarks: ["c2", "c1"],
    recent: [{ id: "c2", at: 50 }, { id: "c1", at: 5 }],
    exam: {
      version: 1,
      stats: {
        "mcq-001": { attempts: 2, correct: 1, lastCorrect: true, updatedAt: 20 },
        "mcq-002": { attempts: 1, correct: 0, lastCorrect: false, updatedAt: 15 },
      },
      history: [{ id: "ex-2", date: "2026-11-20T00:00:00.000Z", label: "Full", total: 50, correct: 42, rawPct: 84, scaled: 772, passed: true, topTrap: "" }],
    },
    prefs: { theme: "dark", examVersion: "701", lensId: "cs0-003", recallMode: true, textSize: "large" },
  });
  const mergedProgress = mergeProgress(localBundle, incomingBundle, { replace: false });
  check(
    "merge keeps more-reviewed alpha card",
    mergedProgress.srs.cards["t:c1:alpha"].reps === 4 && mergedProgress.srs.cards["t:c1:alpha"].lapses === 1
  );
  check("merge keeps local-only card, key-points card, and incoming card", mergedProgress.srs.cards["t:c2:local"].reps === 3 && mergedProgress.srs.cards["k:c5"].reps === 2 && mergedProgress.srs.cards["q:c90:1"].reps === 2);
  check("merge keeps local new-card cap", mergedProgress.srs.settings.newPerDay === 20);
  check("merge unions bookmarks in existing order", mergedProgress.bookmarks.join() === "c1,c2");
  check("merge recent is newest first", mergedProgress.recent.map((item) => item.id).join() === "c2,c1,c3");
  check("merge dedupes mock history by id", mergedProgress.mockHistory.filter((item) => item.id === "old-mock").length === 1);
  check("merge keeps the newer copy of a shared attempt", mergedProgress.mockHistory.find((item) => item.id === "old-mock").correct === 9);
  check(
    "merge applies incoming prefs and defaults unset theme to dark",
    mergedProgress.prefs.theme === "dark" &&
    mergedProgress.prefs.examVersion === "701" &&
    mergedProgress.prefs.lensId === "cs0-003" &&
    mergedProgress.prefs.recallMode === true &&
    mergedProgress.prefs.textSize === "large" &&
    normalizePrefs({}).theme === "dark"
  );
  check(
    "merge combines mock exam stats and history",
    mergedProgress.exam.stats["mcq-001"].attempts === 2 &&
    mergedProgress.exam.stats["mcq-001"].lastCorrect === true &&
    mergedProgress.exam.stats["mcq-002"].lastCorrect === false &&
    mergedProgress.exam.history.length === 2 &&
    mergedProgress.exam.history[0].id === "ex-2"
  );
  check("merge writes exam version onto the srs scope", mergedProgress.srs.settings.scope.examVersion === "701" && mergedProgress.srs.settings.scope.branchIds.includes("cyber"));

  const kpMem = memoryStorage();
  const kpStore = emptyStore();
  const kpId = keyPointsCardId("c5");
  review(kpStore, kpId, "good", 1000);
  saveStore(kpStore, kpMem);
  const kpReloaded = loadStore(kpMem);
  check(
    "key points card k:<nodeId> survives sanitizeStore, storage round-trip, and nodeIdFromCardId",
    kpId === "k:c5" &&
    kpReloaded.cards["k:c5"]?.reps === 1 &&
    nodeIdFromCardId("k:c5") === "c5"
  );

  check(
    "prototype keys are rejected by cleanId, sanitizeNotes, sanitizePbqProgress, and sanitizeExamStore",
    cleanId("__proto__") === "" &&
    cleanId("constructor") === "" &&
    cleanId("toString") === "" &&
    Object.keys(sanitizeNotes({ __proto__: { text: "x", updatedAt: 1 }, constructor: { text: "x", updatedAt: 1 }, toString: { text: "x", updatedAt: 1 } })).length === 0 &&
    Object.keys(sanitizePbqProgress({ constructor: { bestScore: 1, total: 1, attempts: 1 }, toString: { bestScore: 1, total: 1, attempts: 1 } })).length === 0 &&
    Object.keys(sanitizeExamStore({ stats: { constructor: { attempts: 1, correct: 1, lastCorrect: true }, toString: { attempts: 1, correct: 1, lastCorrect: true } }, history: [] }).stats).length === 0
  );

  const replaced = mergeProgress(localBundle, incomingBundle, { replace: true });
  check("replace drops local-only card", !replaced.srs.cards["t:c2:local"] && !replaced.srs.cards["k:c5"] && replaced.srs.cards["q:c90:1"]);
  check("replace takes incoming daily cap", replaced.srs.settings.newPerDay === 5);
  check("replace uses incoming bookmarks and exam history", replaced.bookmarks.join() === "c2,c1" && replaced.exam.history.length === 1 && replaced.exam.history[0].id === "ex-2");

  const sameStamp = mergeHistory(
    [mockAttempt({ id: "one", date: "2026-11-20T12:00:00.000Z" })],
    [mockAttempt({ id: "two", date: "2026-11-20T12:00:00.000Z", correct: 9 })]
  );
  check("mock history dedupes identical timestamps", sameStamp.length === 1 && sameStamp[0].id === "two");

  const cappedCurrent = [];
  const cappedIncoming = [];
  for (let i = 0; i < 40; i++) cappedCurrent.push(mockAttempt({ id: `a-${i}`, date: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString() }));
  for (let i = 0; i < 30; i++) cappedIncoming.push(mockAttempt({ id: `b-${i}`, date: new Date(Date.UTC(2026, 1, 1, 0, i)).toISOString() }));
  const historyCapped = mergeHistory(cappedCurrent, cappedIncoming);
  check("mock history caps at 50 newest", historyCapped.length === 50 && historyCapped[0].id === "b-29" && !historyCapped.some((item) => item.id === "a-0"));

  const legacy = {
    v: 1,
    exportedAt: "2026-01-01T00:00:00.000Z",
    settings: { newPerDay: 10 },
    cards: { "t:c9:zeta": srsCard({ reps: 8, lapses: 0, last: 9 }) },
  };
  const legacyMerged = mergeProgress(localBundle, legacy, { replace: false });
  check("legacy srs import merges cards and keeps bookmarks", legacyMerged.srs.cards["t:c9:zeta"].reps === 8 && legacyMerged.bookmarks.includes("c1") && legacyMerged.mockHistory.length === 1);

  const cleanedNotes = sanitizeNotes({
    "bad id": { text: "x", updatedAt: 1 },
    c1: { text: "  ", updatedAt: 5 },
    c2: { text: "keep", updatedAt: "nope" },
    c3: { text: 12, updatedAt: 3 },
  });
  check(
    "notes sanitize drops blanks and bad ids",
    cleanedNotes.c2.text === "keep" && cleanedNotes.c2.updatedAt === 0 && !cleanedNotes.c1 && !cleanedNotes.c3 && !cleanedNotes["bad id"]
  );
  const noteMerged = mergeNotes(
    { c1: { text: "local", updatedAt: 10 }, c2: { text: "newer local", updatedAt: 50 }, c3: { text: "only local", updatedAt: 1 } },
    { c1: { text: "incoming", updatedAt: 20 }, c2: { text: "older", updatedAt: 40 }, c4: { text: "only incoming", updatedAt: 2 }, c5: { text: "   ", updatedAt: 9 } }
  );
  check("notes newest wins", noteMerged.c1.text === "incoming" && noteMerged.c1.updatedAt === 20);
  check("notes older incoming loses", noteMerged.c2.text === "newer local");
  check("notes keeps one-sided entries", noteMerged.c3.text === "only local" && noteMerged.c4.text === "only incoming" && !noteMerged.c5);
  check("notes tie keeps local", mergeNotes({ c1: { text: "local", updatedAt: 5 } }, { c1: { text: "other", updatedAt: 5 } }).c1.text === "local");

  const notesLocalBundle = buildProgressBundle({
    notes: { c1: { text: "local", updatedAt: 10 }, c2: { text: "stay", updatedAt: 3 } },
    bookmarks: ["c1"],
  });
  const notesIncomingBundle = buildProgressBundle({
    notes: { c1: { text: "remote", updatedAt: 11 }, c9: { text: "added", updatedAt: 4 } },
    bookmarks: ["c9"],
  });
  const notesMerged = mergeProgress(notesLocalBundle, notesIncomingBundle, { replace: false });
  check(
    "progress merge notes newest per node",
    notesMerged.notes.c1.text === "remote" && notesMerged.notes.c2.text === "stay" && notesMerged.notes.c9.text === "added"
  );
  const notesReplaced = mergeProgress(notesLocalBundle, notesIncomingBundle, { replace: true });
  check(
    "progress replace takes incoming notes",
    notesReplaced.notes.c1.text === "remote" && !notesReplaced.notes.c2 && notesReplaced.notes.c9.text === "added"
  );
  const legacyNotesMerge = mergeProgress(notesLocalBundle, legacy, { replace: false });
  const legacyNotesReplace = mergeProgress(notesLocalBundle, legacy, { replace: true });
  check(
    "legacy progress file keeps personal notes",
    legacyNotesMerge.notes.c1.text === "local" && legacyNotesMerge.notes.c2.text === "stay" && legacyNotesReplace.notes.c2.text === "stay"
  );

  const history = [
    mockAttempt({
      id: "a",
      date: "2026-11-01T00:00:00.000Z",
      examVersion: "801",
      correct: 6,
      domains: [
        { id: "sy0-d1", label: "Concepts", correct: 5, total: 5, pct: 100 },
        { id: "sy0-d2", label: "Threats", correct: 1, total: 5, pct: 20 },
      ],
    }),
    mockAttempt({
      id: "b",
      date: "2026-11-02T00:00:00.000Z",
      examVersion: "801",
      correct: 6,
      domains: [
        { id: "sy0-d1", label: "Concepts", correct: 2, total: 5, pct: 40 },
        { id: "sy0-d2", label: "Threats", correct: 4, total: 5, pct: 80 },
      ],
    }),
    mockAttempt({
      id: "c",
      date: "2026-11-03T00:00:00.000Z",
      examVersion: "701",
      correct: 0,
      total: 5,
      domains: [{ id: "sy0-d4", label: "Ops", correct: 0, total: 5, pct: 0 }],
    }),
  ];
  check("weakest domain across 801 attempts", weakestDomainFromHistory(history, "801").id === "sy0-d2");
  check("weakest domain respects exam version", weakestDomainFromHistory(history, "701").id === "sy0-d4");
  check(
    "weakest domain tie prefers more questions then smaller id",
    weakestDomain([
      { id: "sy0-d5", label: "Prog", correct: 1, total: 2, pct: 50 },
      { id: "sy0-d1", label: "Concepts", correct: 2, total: 4, pct: 50 },
    ]).id === "sy0-d1" &&
    weakestDomain([
      { id: "sy0-d5", label: "Prog", correct: 1, total: 4, pct: 25 },
      { id: "sy0-d3", label: "Arch", correct: 1, total: 4, pct: 25 },
    ]).id === "sy0-d3"
  );
  const once = appendMockAttempt([], mockAttempt({ id: "once", date: "2026-11-04T00:00:00.000Z" }));
  const twice = appendMockAttempt(once, mockAttempt({ id: "once", date: "2026-11-04T00:00:00.000Z" }));
  check("append does not duplicate an attempt", twice.length === 1);

  const pools = [];
  for (const domain of domainsForVersion("801")) {
    for (let i = 0; i < 30; i++) pools.push({ id: `q:${domain.id}:${i}`, domainId: domain.id });
  }
  const drawn = pickMockQuestions(pools, domainsForVersion("801"), 10, () => 0);
  check("mock draw follows the requested length", drawn.length === 10);

  const mem = memoryStorage();
  writeProgress(mem, localBundle);
  check(
    "progress keys",
    mem.getItem(BOOKMARKS_KEY).includes("c1") &&
    mem.getItem(MOCK_HISTORY_KEY).includes("old-mock") &&
    mem.getItem(EXAM_STORAGE_KEY).includes("mcq-001") &&
    mem.getItem(LENS_CHOICE_KEY) === "sy0-801" &&
    mem.getItem(RECALL_MODE_KEY) == null &&
    mem.getItem(TEXT_SIZE_KEY) == null
  );
  const collected = collectProgress(mem);
  check("storage round trip", collected.bookmarks.includes("c1") && collected.mockHistory.length === 1 && collected.srs.cards["t:c2:local"].reps === 3 && collected.exam.stats["mcq-001"].attempts === 1);
  upsertNote(mem, "c1", "  on device ", 8);
  check("note upsert", JSON.parse(mem.getItem(NOTES_KEY)).c1.text === "  on device " && JSON.parse(mem.getItem(NOTES_KEY)).c1.updatedAt === 8);
  check("collect reads notes", collectProgress(mem).notes.c1.text === "  on device ");
  upsertNote(mem, "c1", "   ", 9);
  check("blank note deleted", mem.getItem(NOTES_KEY) == null);

  const progressKey = await deriveKey("progress passphrase", randomBytes(16), 1000, true);
  const secretBundle = buildProgressBundle({
    exportedAt: "2026-11-27T00:00:00.000Z",
    srs: { cards: { "t:node:secret-token-zxq": srsCard({ reps: 6, lapses: 1, last: 42 }) } },
    mockHistory: [mockAttempt({ id: "enc-1", date: "2026-11-27T00:00:00.000Z" })],
    bookmarks: ["secret-token-zxq"],
    recent: [{ id: "secret-token-zxq", at: 7 }],
    notes: { "secret-token-zxq": { text: "private scratch", updatedAt: 9 } },
    inbox: [{
      id: "in-secret",
      text: "inbox-secret-token-qq",
      createdAt: 3,
      updatedAt: 4,
      linkedNodeId: "secret-token-zxq",
    }],
    prefs: { theme: "dark", examVersion: "801", lensId: "sy0-801", recallMode: true, textSize: "compact" },
  });
  const envelope = await encryptProgress(progressKey, secretBundle);
  const envelopeText = JSON.stringify(envelope);
  check("encrypted export is an envelope", envelope.alg === "AES-GCM" && !envelopeText.includes("secret-token-zxq") && !envelopeText.includes("private scratch") && !envelopeText.includes("inbox-secret-token-qq"));
  const decrypted = await readProgressPayload(envelopeText, progressKey);
  check(
    "encrypted round trip",
    decrypted.srs.cards["t:node:secret-token-zxq"].reps === 6 &&
    decrypted.bookmarks.includes("secret-token-zxq") &&
    decrypted.mockHistory[0].id === "enc-1" &&
    decrypted.notes["secret-token-zxq"].text === "private scratch" &&
    decrypted.inbox[0].text === "inbox-secret-token-qq" &&
    decrypted.inbox[0].linkedNodeId === "secret-token-zxq"
  );
  const plainRead = await readProgressPayload(JSON.stringify(secretBundle), null);
  check("plain json import", plainRead.srs.cards["t:node:secret-token-zxq"].reps === 6 && plainRead.prefs.theme === "dark" && plainRead.notes["secret-token-zxq"].updatedAt === 9 && plainRead.inbox[0].text === "inbox-secret-token-qq");
  let badPass = "";
  try {
    const otherKey = await deriveKey("wrong passphrase", randomBytes(16), 1000, true);
    await readProgressPayload(envelopeText, otherKey);
  } catch (err) {
    badPass = err.code;
  }
  check("wrong passphrase rejected", badPass === "decrypt");
  let badJson = "";
  try { await readProgressPayload("{", null); } catch (err) { badJson = err.code; }
  check("malformed progress rejected", badJson === "malformed");
  let notProgress = "";
  try { await readProgressPayload(JSON.stringify({ hello: 1 }), null); } catch (err) { notProgress = err.code; }
  check("unrecognised json rejected", notProgress === "malformed");

  return progressKey;
}
export async function runInbox() {
  const ibox = memoryStorage();
  let inboxItems = addInboxItem(ibox, { id: "in-a", text: "  first thought  ", linkedNodeId: "c1", now: 10 });
  check("inbox add trims text and keeps the topic link", inboxItems.length === 1 && inboxItems[0].text === "first thought" && inboxItems[0].linkedNodeId === "c1" && inboxItems[0].createdAt === 10 && inboxItems[0].updatedAt === 10 && ibox.getItem(INBOX_KEY).includes("in-a"));
  inboxItems = addInboxItem(ibox, { id: "in-b", text: "second thought", now: 20 });
  check("inbox lists newest first", loadIds(ibox) === "in-b,in-a");
  addInboxItem(ibox, { id: "in-c", text: "no link", linkedNodeId: "bad id", now: 15 });
  check("inbox drops an invalid topic link", !inboxItems.find((item) => item.id === "in-c") && JSON.parse(ibox.getItem(INBOX_KEY)).find((item) => item.id === "in-c").linkedNodeId == null);
  const beforeBlank = JSON.parse(ibox.getItem(INBOX_KEY)).length;
  addInboxItem(ibox, { text: "   ", now: 16 });
  check("blank inbox capture is ignored", JSON.parse(ibox.getItem(INBOX_KEY)).length === beforeBlank);
  inboxItems = updateInboxItem(ibox, "in-a", { text: "edited thought" }, 30);
  check("inbox edit keeps the newer text first", inboxItems[0].id === "in-a" && inboxItems[0].text === "edited thought" && inboxItems[0].linkedNodeId === "c1");
  inboxItems = updateInboxItem(ibox, "in-a", { archived: true }, 40);
  check("inbox archive toggles the flag", inboxItems.find((item) => item.id === "in-a").archived === true);
  inboxItems = updateInboxItem(ibox, "in-a", { text: "   " }, 50);
  check("empty inbox edit deletes the capture", !inboxItems.some((item) => item.id === "in-a"));
  inboxItems = removeInboxItem(ibox, "in-b");
  check("inbox delete removes one capture", !inboxItems.some((item) => item.id === "in-b") && inboxItems.some((item) => item.id === "in-c"));
  removeInboxItem(ibox, "in-c");
  check("empty inbox removes its storage key", ibox.getItem(INBOX_KEY) == null);
  check(
    "inbox sanitize drops bad ids and caps at 400 newest",
    sanitizeInbox([{ id: "bad id", text: "x", createdAt: 1, updatedAt: 1 }, { id: "in-ok", text: "  ", createdAt: 1, updatedAt: 1 }]).length === 0 &&
    sanitizeInbox(Array.from({ length: 401 }, (_, i) => ({ id: `in-${i}`, text: `t${i}`, createdAt: i, updatedAt: i }))).length === 400 &&
    sanitizeInbox(Array.from({ length: 401 }, (_, i) => ({ id: `in-${i}`, text: `t${i}`, createdAt: i, updatedAt: i })))[0].id === "in-400"
  );
  const mergedInbox = mergeInbox(
    [{ id: "in-1", text: "local", createdAt: 1, updatedAt: 10 }, { id: "in-2", text: "stay", createdAt: 1, updatedAt: 5 }],
    [{ id: "in-1", text: "incoming", createdAt: 1, updatedAt: 20 }, { id: "in-2", text: "older", createdAt: 1, updatedAt: 4 }, { id: "in-3", text: "added", createdAt: 2, updatedAt: 6 }]
  );
  check("inbox merge keeps the newer text", mergedInbox.find((item) => item.id === "in-1").text === "incoming" && mergedInbox.find((item) => item.id === "in-2").text === "stay" && mergedInbox.some((item) => item.id === "in-3"));
  check("inbox merge tie keeps the local copy", mergeInbox(
    [{ id: "in-1", text: "local", createdAt: 1, updatedAt: 5 }],
    [{ id: "in-1", text: "other", createdAt: 1, updatedAt: 5 }]
  )[0].text === "local");
  const md = inboxToMarkdown([{
    id: "in-1",
    text: "remember the CAM table",
    createdAt: Date.parse("2026-11-27T00:00:00.000Z"),
    updatedAt: Date.parse("2026-11-27T00:00:00.000Z"),
    linkedNodeId: "nrt-ospf",
  }], { "nrt-ospf": "OSPF" });
  check("inbox markdown names the linked topic", md.includes("## Open") && md.includes("remember the CAM table") && md.includes("OSPF") && md.includes("`nrt-ospf`") && md.includes("## Archived"));
  check("inbox json round trip", JSON.parse(inboxToJson([{ id: "in-1", text: "batch", createdAt: 1, updatedAt: 2 }])).inbox[0].text === "batch");

  const withInbox = buildProgressBundle({
    inbox: [{ id: "in-keep", text: "keep me", createdAt: 1, updatedAt: 5 }],
    bookmarks: ["c1"],
  });
  const olderProgress = {
    version: 1,
    exportedAt: "2026-01-01T00:00:00.000Z",
    srs: withInbox.srs,
    mockHistory: [],
    bookmarks: ["c9"],
    recent: [],
    notes: {},
    prefs: withInbox.prefs,
  };
  const keptInbox = mergeProgress(withInbox, olderProgress, { replace: false });
  const keptInboxReplace = mergeProgress(withInbox, olderProgress, { replace: true });
  check(
    "older progress file without inbox leaves local captures",
    keptInbox.inbox.length === 1 && keptInbox.inbox[0].text === "keep me" && keptInboxReplace.inbox[0].text === "keep me"
  );
  const mixedInbox = mergeProgress(withInbox, buildProgressBundle({
    inbox: [
      { id: "in-keep", text: "newer", createdAt: 1, updatedAt: 9 },
      { id: "in-add", text: "added", createdAt: 2, updatedAt: 3 },
    ],
  }), { replace: false });
  check(
    "progress merge combines inbox captures by id",
    mixedInbox.inbox.find((item) => item.id === "in-keep").text === "newer" && mixedInbox.inbox.some((item) => item.id === "in-add")
  );
  const replacedInbox = mergeProgress(withInbox, buildProgressBundle({
    inbox: [{ id: "in-new", text: "only incoming", createdAt: 1, updatedAt: 2 }],
  }), { replace: true });
  check("progress replace takes the incoming inbox", replacedInbox.inbox.length === 1 && replacedInbox.inbox[0].id === "in-new");

  const inboxStore = memoryStorage();
  addInboxItem(inboxStore, { id: "in-rt", text: "captured on device", linkedNodeId: "c1", now: 8 });
  check("collect progress reads the inbox", collectProgress(inboxStore).inbox[0].text === "captured on device" && collectProgress(inboxStore).inbox[0].linkedNodeId === "c1");
  const inboxOther = memoryStorage();
  writeProgress(inboxOther, collectProgress(inboxStore));
  check("write progress stores kc-inbox-v1", JSON.parse(inboxOther.getItem(INBOX_KEY))[0].id === "in-rt");
  writeProgress(inboxOther, buildProgressBundle({ inbox: [] }));
  check("writing an empty inbox removes the key", inboxOther.getItem(INBOX_KEY) == null);

  function loadIds(storage) {
    return JSON.parse(storage.getItem(INBOX_KEY)).map((item) => item.id).join();
  }

}
