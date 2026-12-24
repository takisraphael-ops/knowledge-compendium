# Knowledge Compendium

A static mind map of study notes. The map reads branch files at runtime, so a new set of notes is a new JSON file plus one line in the catalog. Notes that will be published are encrypted at rest. The browser asks for a passphrase, derives a key with PBKDF2, and decrypts with AES-GCM. Plaintext never leaves the machine.

This deployment publishes the owner's notes **encrypted** in `data/`. Without the passphrase the files are unreadable ciphertext. (The original fictional sample and its `open-sesame` passphrase were removed.)

## Run it locally

From this directory:

```bash
python3 -m http.server 8734
```

Open `http://127.0.0.1:8734`. The page must be served over HTTP. Opening the HTML file directly cannot fetch the catalog. Unlock with your passphrase.

The home screen is a **Tactical Study Hub** with a live status strip (**Continue**, **Due today**, and **SY0-801 Readiness**) above the seven subject cards (**Cybersecurity**, **Computers & hardware**, **Networking**, **Biology & nutrition**, **Logic, maths & reasoning**, **Humanities**, and **Language & learning**), each showing topic counts and a mastery progress bar. Click or tap a subject to open the two-pane outline reader with mastery dots, personal-note indicators, **All / SY0-801 / Noted** sidebar filters, a sticky **On This Page** TOC on wide desktops (`≥ 1280px`), click-to-reveal **Practice** accordions, and **← Previous / Next →** topic navigation.

### Subjects

| Slug | Title | Sub-branches |
| --- | --- | --- |
| `cybersecurity` | Cybersecurity | Unchanged (`cyber`) |
| `hardware` | Computers & hardware | `p0` Computer hardware, `p1` Computing fundamentals |
| `networking` | Networking | Unchanged (`net`) |
| `biology` | Biology & nutrition | Unchanged (`p2`) |
| `logic` | Logic, maths & reasoning | `p4` Logic, reasoning & rhetoric, `p8` Mathematics |
| `humanities` | Humanities | `p7` History, philosophy & religion, `p6` Economics & politics |
| `language` | Language & learning | `p3` Language & vocabulary, `p5` Learning & education |

### Finding your place

- The breadcrumb **Home › Subject › …** steps back to the overview or to a parent.
- The subject menu in the header jumps between subjects, or back to the overview.
- Deep links use the URL hash, so the browser back button and a refresh keep your place:
  - `#/` — overview
  - `#/networking` — that subject's outline reader
  - `#/networking/nrt-ospf` — the same outline reader with that topic selected
  - `#/networking/nrt/` — focused on a sub-branch (note the trailing slash)
- Retired subject routes still work and redirect to their nested sub-branch: `#/computing` → `#/hardware/p1/`, `#/mathematics` → `#/logic/p8/`, `#/economics` → `#/humanities/p6/`, `#/history` → `#/humanities/p7/`, and `#/learning` → `#/language/p5/`.
- Older links of the form `#nrt-ospf` or `#c206` still work: they redirect into the subject path.
- Press `Ctrl+K` / `Cmd+K` / `/` (or click **Search…**) to open the **Command Palette** across **Topics**, **PBQs**, **SY0-801 Objectives**, and **Glossary** terms, with arrow-key navigation and `Enter` to jump directly.

The browser decrypts the catalog once so search and readiness run across everything without shipping plaintext.

## How a catalog is laid out

```
data/index.json              public catalog: KDF salt, iteration count, branch file names
data/<branch>.enc.json       AES-GCM ciphertext of one branch file
private/*.json               your real plaintext (gitignored — do not commit)
```

`data/index.json` lists branch files. It does not contain note text. Each branch file is either a `{ "nodes": [ ... ] }` object or a bare array. Every node has:

| Field | Meaning |
| --- | --- |
| `id` | Stable id. The map root is `root`. |
| `title` | Label on the map. |
| `parentId` | Parent id, or `null` for the root. A branch file may parent its top node at `root`, which lives in `tree.json`. |
| `summary` | Short text in the side panel. |
| `text` | Full original notes. May be omitted when word-for-word identical to `tidy`; the app falls back to `tidy`. See the markup below. |
| `tidy` | Tidied version of `text`, shown first when present. |
| `docs` | Source-document codes, used by the filter chips. |
| `tags` | Free tags. `placeholder` marks a branch that is only a link so far. |
| `link`, `linkLabel` | Optional external link shown in the panel. |

`tools/encrypt` writes `tree.json` first, then the other files in alphabetical order. Children of a shared parent keep that order.

### Note markup

`text` is rendered only when **More depth** is opened.

- A line `@@ Source name` starts a labelled source block. Use one per document when a topic merges several sources.
- `### Heading` and `#### Heading` become subheadings.
- Lines starting with `- `, `* `, or `• ` become bullets.
- Lines starting with `1. ` become a numbered list.
- A run of `| cell | cell |` rows becomes a table. The first row is the header. A `| --- |` separator row is ignored.
- Other non-empty lines are paragraphs.
- `**bold**`, `` `code` ``, and `http` links are recognised inside a line.
- A `:::diagram` … `:::` block embeds a sanitised SVG figure. A `:::puzzle` … `:::` block embeds a drag-and-drop practice puzzle (JSON, plus an optional background SVG). The puzzle format is in [docs/puzzle-format.md](docs/puzzle-format.md); a live preview is `tools/puzzle-demo.html`.

Known source codes and the names shown on chips:

| Code | Name |
| --- | --- |
| CS | Computer Security |
| CT | CompTIA notes |
| GC | Google Cybersecurity Certificate |
| CY | Cyberstudy notebook |
| NM | cybersecurity-nomenclature-additions |
| GG | GCC glossary |
| G1 | GCC Course 1 glossary |
| ME | Added in the compendium |

Any other code is shown as itself. Add a name in `DOC_NAMES` inside `js/model.js` if you want a label.

## Add or update notes

1. Keep the real plaintext **outside git**, in `private/` (already ignored):

```bash
mkdir -p private
# copy your branch files in, for example:
#   private/tree.json
#   private/cybersecurity.json
```

`tree.json` holds the root and any top-level branches. Each subject is its own file, with the node shape described in the table above. The file name becomes the branch id (`cybersecurity.json` → branch `cybersecurity`).

2. To add a branch later, drop another plaintext file in that directory and encrypt again. You do not edit the page.

3. Encrypt. The tool prompts twice and does not put the passphrase on the command line. A non-interactive run can use the environment (avoid shell history if that matters to you):

```bash
node tools/encrypt --input private --output data
```

```bash
KC_PASSPHRASE='a long passphrase' node tools/encrypt --input private --output data
```

What that does:

- PBKDF2-SHA-256, 600,000 iterations, 16-byte salt, AES-256-GCM, 12-byte IV per file.
- The branch id is bound as additional authenticated data, so one file cannot be swapped onto another's name.
- The same Web Crypto calls run in Node and in the browser.
- Re-running reuses the salt and iteration count already in `data/index.json`, so an unlock remembered in the browser keeps working. `--fresh-salt` rotates the salt and forces every file to be rewritten.
- Each file is decrypted in memory before it is written. Plaintext is not copied into `data/`.
- Stale `*.enc.json` files in the output directory are removed. When `lenses.json` / `pbqs.json` plaintext is not in `--input`, encrypt into a scratch output directory (seeded with `data/index.json`) and copy the generated files back into `data/` so `lenses.enc.json` and `pbqs.enc.json` are preserved.
- After pulling the seven-subject rebalance, refresh any local `private/` masters by decrypting the updated `data/` files before running `tools/merge_edits` or `tools/encrypt`.

Check the round trip, the renderer, layout, and merge tool:

```bash
node tools/selftest.mjs
```

If `private/tree.json` and `private/cybersecurity.json` are present, the self-test also lays out that corpus and renders its notes. It prints counts only.

## Editing on the site

Edits are an overlay in this browser. They do not change the encrypted files until you merge them yourself.

- **Edit** changes the title, summary, notes, sources, and tags.
- **Add subtopic** creates a topic under the one you are reading.
- **Move** picks a new parent. A topic cannot be moved under itself.
- **Delete** removes that topic and its subtopics from the map.

The overlay is encrypted with the same key and stored in `localStorage`. **Export edits** downloads `compendium-edits-YYYY-MM-DD.json` and copies it. That file is plaintext on purpose, so you can merge it. It contains whatever note text you changed. **Import edits** replaces the overlay on this device. **Discard edits** deletes it.

**Remember the unlock on this device** stores the derived key, not the passphrase, as a non-extractable `CryptoKey` in IndexedDB. The page can use it to decrypt, but its raw bytes cannot be read back out, even from devtools. Anyone who can open the site in that browser profile can still unlock the notes, so leave it off on a shared computer. (Older versions kept the raw key in `localStorage`; it is moved into IndexedDB on the next visit.)

Personal notes (**Your notes**) and **Inbox** captures are encrypted with the same key before they are written to `localStorage`, and the plaintext is dropped on **Lock**. Notes saved in plaintext by an older version are encrypted and the plaintext copy deleted on the next unlock. If a stored copy does not decrypt with the passphrase in use (for example after `--fresh-salt`), it is moved aside to `kc-notes-sealed-v1:unreadable` / `kc-inbox-sealed-v1:unreadable` rather than overwritten. **Lock** hides the map until the passphrase (or the saved key) is used again. **Forget this device** deletes the saved key.

## Merge edits back into the master files

After exporting:

```bash
python3 tools/merge_edits compendium-edits-2026-11-20.json private/ --dry-run
python3 tools/merge_edits compendium-edits-2026-11-20.json private/
```

A single file works too: `python3 tools/merge_edits edits.json private/cybersecurity.json`.

The tool inserts added topics into the branch file that contains the parent, applies `changed` fields, and deletes ids (including descendants of a deleted parent). Then encrypt again and, once you have reloaded the new ciphertext, discard the local overlay so those edits are not applied twice.

```bash
node tools/encrypt --input private --output data
```

Commit only `data/` (ciphertext and the catalog). Do not commit `private/` or the exported edits if they contain real notes.

## Deploy to GitHub Pages

The site is static. There is no build step.

```bash
node tools/encrypt --input private --output data
git add data/index.json data/*.enc.json
git commit -m "Update encrypted notes"
git push origin main
```

In the GitHub repository: **Settings → Pages → Build and deployment → Deploy from a branch**. Choose `main` and `/ (root)`, then save. The site is served at `https://<user>.github.io/<repo>/`. Paths are relative, so a project site works without a base-url setting. `.nojekyll` is included so GitHub Pages serves the files as they are.

The catalog and ciphertext are public. Security is the passphrase. PBKDF2 with 600,000 iterations makes a casual guess expensive and does not rescue a short or reused passphrase. Use a long one. The page sends `noindex`, and nothing in the app uploads the passphrase or the decrypted notes.

Serve the same folder with any static host. `python3 -m http.server` is enough to preview.

## Reader behaviour

- Subjects open directly into a two-pane outline reader: a collapsible left hierarchy sidebar on desktop (a slide-over drawer on mobile viewports `<= 700px`) beside a centered dark-first reading pane.
- **← Previous / Next →** buttons at the bottom of each topic walk the active subject in outline order.
- Search (two characters or more) highlights matching titles across the outline and opens matches straight in the reader.
- The source menu filters the outline and reader to topics (and their ancestors) belonging to the selected document.
- Dark mode is the default for new sessions, with a Light / Dark toggle and an **Aa** reading text-size control (`Default / Large / Compact`) in the top bar.
- Topic explanations open by default as un-boxed editorial prose with render-time echo deduplication, a single collapsed **Source notes** drawer, a pinned reading progress bar, semantic log/CLI terminal cards with 1-click Copy, and a persisted **Recall mode** toggle that brings Practice and **My notes** above a **Reveal explanation** bar.

## Project layout

| Path | Role |
| --- | --- |
| `index.html`, `css/*.css`, `js/` | The site (`css/` holds 20 ordered stylesheets loaded via `<link>` tags, including `css/overview.css` and `css/exam.css`). `js/crypto.js` is shared with the encrypt tool. |
| `js/main.js` | Boot wiring, event binding, and service worker registration. |
| `js/state.js` | Shared app state, DOM references, store handle, and late-bound `app` dispatcher. |
| `js/theme.js`, `js/ui-kit.js`, `js/derived.js`, `js/edits-overlay.js`, `js/editor.js`, `js/diagram-lightbox.js`, `js/glossary-view.js`, `js/search-ui.js`, `js/progress-io.js`, `js/personal-notes.js`, `js/nav.js`, `js/overview-view.js`, `js/outline-view.js`, `js/router.js`, `js/topic-panel.js`, `js/chrome.js`, `js/unlock.js` | Feature modules extracted from `main.js` (acyclic DAG; upward calls go through `app.*`). |
| `js/reader-content.js` | Pure render-time echo deduplication, `See also` link parsing, and Recall Mode state helpers. |
| `js/reader-polish.js` | Semantic log/CLI terminal card highlighting and Copy controls, `Aa` text-size state, reading progress bar, table scroll edge fades, and per-subject accent mapping. |
| `js/revise.js`, `js/revise-state.js`, `js/revise-ui.js`, `js/revise-session.js`, `js/revise-mock.js`, `js/revise-pbq.js`, `js/revise-readiness.js`, `js/revise-exam.js`, `js/mcq.js` | Revision facade (`revise.js`), split modules sharing state via `revise-state.js` / `reviseApi`, and the SY0-801 Scenario MCQ Mock Exam simulator (`mcq.js`, `data/mcqs.enc.json`). |
| `js/notes-markup.js`, `js/abbr-lists.js` | Note parser/sanitiser extracted from `js/notes.js`; static word lists extracted from `js/abbr.js`. |
| `js/sealed-storage.js` | Keeps personal notes and inbox captures encrypted in `localStorage`. |
| `js/keystore.js` | Remembers the unlock as a non-extractable key in IndexedDB. |
| `tests/` | Area test suites and shared harness (`tests/harness.mjs`). |
| `tools/encrypt` | Encrypt a directory of plaintext branch files. |
| `tools/merge_edits` | Fold an exported edit file into the plaintext masters. |
| `tools/fingerprint.mjs` | Computes a structural/content SHA-256 fingerprint of decrypted data (outputs stay outside git). |
| `tools/selftest.mjs` | Runs every suite in `tests/` in order. |
| `.github/workflows/selftest.yml` | Runs the self-test on every push and pull request. |
