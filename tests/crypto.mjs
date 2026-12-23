import { check, root } from "./harness.mjs";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decryptJson, deriveKey, encryptJson, randomBytes } from "../js/crypto.js";

export async function runCrypto() {
  const salt = randomBytes(16);
  const key = await deriveKey("correct horse battery", salt, 100000, true);
  const secret = { nodes: [{ id: "x", title: "Hidden", text: "@@ Source\n- one" }] };
  const blob = await encryptJson(key, secret, "demo");
  const back = await decryptJson(key, blob, "demo");
  check("round trip", JSON.stringify(back) === JSON.stringify(secret));
  let rejected = false;
  try {
    const other = await deriveKey("nope", salt, 100000, true);
    await decryptJson(other, blob, "demo");
  } catch {
    rejected = true;
  }
  check("wrong passphrase rejected", rejected);
  let swapped = false;
  try {
    await decryptJson(key, blob, "other-branch");
  } catch {
    swapped = true;
  }
  check("swapped branch id rejected", swapped);
  const packed = await encryptJson(key, secret, "demo", { compress: true });
  check("compressed payload flagged", packed.comp === "deflate");
  const packedBack = await decryptJson(key, packed, "demo");
  check("compressed round trip", JSON.stringify(packedBack) === JSON.stringify(secret));
  check("uncompressed payload has no comp flag", blob.comp == null);

  const dir = await mkdtemp(join(tmpdir(), "kc-merge-"));
  await mkdir(join(dir, "plain"), { recursive: true });
  await writeFile(join(dir, "plain", "tree.json"), JSON.stringify({ nodes: [{ id: "root", title: "Root", parentId: null, summary: "", text: "", docs: [], tags: [] }] }));
  await writeFile(join(dir, "plain", "galley.json"), JSON.stringify({
    nodes: [
      { id: "g-stew", title: "Stew", parentId: "root", summary: "", text: "", docs: [], tags: [] },
      { id: "g-salt", title: "Salt", parentId: "g-stew", summary: "Old salt note", text: "", docs: [], tags: [] },
      { id: "g-long", title: "Long", parentId: "g-stew", summary: "", text: "", docs: [], tags: [] },
    ],
  }));
  const sampleEdits = {
    v: 1,
    added: [{ id: "g-new", title: "Ash cakes", parentId: "g-stew", summary: "On the coals.", text: "", docs: [], tags: ["stew"] }],
    changed: { "g-salt": { summary: "Updated salt note" } },
    deleted: ["g-long"],
  };
  await writeFile(join(dir, "edits.json"), JSON.stringify(sampleEdits));
  const merged = spawnSync("python3", ["tools/merge_edits", join(dir, "edits.json"), join(dir, "plain")], { cwd: root, encoding: "utf8" });
  check("merge exit", merged.status === 0);
  const galley = JSON.parse(await readFile(join(dir, "plain", "galley.json"), "utf8"));
  const ids = new Set(galley.nodes.map((n) => n.id));
  check(
    "merge result",
    ids.has("g-new") && !ids.has("g-long") && galley.nodes.find((n) => n.id === "g-salt").summary === "Updated salt note"
  );
  const dry = spawnSync("python3", ["tools/merge_edits", join(dir, "edits.json"), join(dir, "plain"), "--dry-run"], { cwd: root, encoding: "utf8" });
  check("merge dry-run", dry.status === 0 && dry.stdout.includes("dry run"));
  await rm(dir, { recursive: true, force: true });

}
