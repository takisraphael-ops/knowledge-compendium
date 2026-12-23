import { check, memoryStorage } from "./harness.mjs";
import { deriveKey, randomBytes } from "../js/crypto.js";
import { INBOX_KEY, NOTES_KEY, addInboxItem, loadInbox, loadNotes, upsertNote } from "../js/progress.js";
import { createSealedStorage } from "../js/sealed-storage.js";

export async function runSealedStorage() {
  // --- sealed storage: personal notes and inbox encrypted at rest -------------
  {
    const sealKey = await deriveKey("sealed-test", randomBytes(16), 1000, false);
    const otherKey = await deriveKey("other-pass", randomBytes(16), 1000, false);
    const backing = memoryStorage();
    backing.setItem(NOTES_KEY, JSON.stringify({ c1: { text: "legacy plain", updatedAt: 5 } }));
    backing.setItem(INBOX_KEY, JSON.stringify([{ id: "in-old", text: "legacy capture", createdAt: 1, updatedAt: 1 }]));
    backing.setItem("kc-theme-v1", "dark");
    const sealed = createSealedStorage(backing);
    check("sealed store reads nothing while locked", sealed.getItem(NOTES_KEY) == null && !sealed.unlocked);
    let threw = false;
    try { sealed.setItem(NOTES_KEY, "{}"); } catch (err) { threw = err.code === "locked"; }
    check("sealed store refuses writes while locked", threw);
    const first = await sealed.unlock(sealKey);
    await sealed.flush();
    check("legacy plaintext notes and inbox are migrated and deleted",
      first.unreadable.length === 0 &&
      backing.getItem(NOTES_KEY) == null && backing.getItem(INBOX_KEY) == null &&
      loadNotes(sealed).c1.text === "legacy plain" && loadInbox(sealed)[0].id === "in-old");
    upsertNote(sealed, "c2", "secret thought", 9);
    addInboxItem(sealed, { text: "captured secret" });
    await sealed.flush();
    const raw = JSON.stringify([...["kc-notes-sealed-v1", "kc-inbox-sealed-v1"].map((k) => backing.getItem(k))]);
    check("sealed copies are ciphertext only", raw.includes("ciphertext") && !raw.includes("secret") && !raw.includes("legacy"));
    check("other keys pass straight through", sealed.getItem("kc-theme-v1") === "dark");
    // A note flushed during Lock still reaches storage with the key it captured.
    upsertNote(sealed, "c3", "written at lock", 10);
    sealed.lock();
    await sealed.flush();
    check("lock drops plaintext from memory", sealed.getItem(NOTES_KEY) == null && Object.keys(loadNotes(sealed)).length === 0);
    const again = createSealedStorage(backing);
    await again.unlock(sealKey);
    const notesBack = loadNotes(again);
    check("sealed notes round-trip across sessions, including a write queued at lock",
      notesBack.c1.text === "legacy plain" && notesBack.c2.text === "secret thought" && notesBack.c3.text === "written at lock" &&
      loadInbox(again).some((item) => item.text === "captured secret"));
    // An older version writing plaintext alongside the sealed copy is merged, newest wins.
    backing.setItem(NOTES_KEY, JSON.stringify({ c2: { text: "newer from old app", updatedAt: 99 } }));
    const merged = createSealedStorage(backing);
    await merged.unlock(sealKey);
    await merged.flush();
    check("plaintext from an older version is merged into the sealed copy", loadNotes(merged).c2.text === "newer from old app" && loadNotes(merged).c3.text === "written at lock" && backing.getItem(NOTES_KEY) == null);
    const before = backing.getItem("kc-notes-sealed-v1");
    const wrong = createSealedStorage(backing);
    const res = await wrong.unlock(otherKey);
    check("a copy that does not decrypt is set aside, never overwritten",
      res.unreadable.includes(NOTES_KEY) && backing.getItem("kc-notes-sealed-v1:unreadable") === before &&
      backing.getItem("kc-notes-sealed-v1") == null && Object.keys(loadNotes(wrong)).length === 0);
    const tampered = memoryStorage();
    const t1 = createSealedStorage(tampered);
    await t1.unlock(sealKey);
    upsertNote(t1, "c1", "bound to its slot", 1);
    await t1.flush();
    tampered.setItem("kc-inbox-sealed-v1", tampered.getItem("kc-notes-sealed-v1"));
    const t2 = createSealedStorage(tampered);
    const tres = await t2.unlock(sealKey);
    check("a sealed copy moved into the other slot fails its AAD check", tres.unreadable.includes(INBOX_KEY) && !tres.unreadable.includes(NOTES_KEY));
  }

}
