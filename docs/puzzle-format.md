# `:::puzzle` — drag-and-drop practice blocks

A puzzle is a fenced block inside a node's note markdown (`expanded`, `tidy` or `text`), parallel to `:::diagram`. It renders as an interactive Security+-style PBQ drill: drag tiles (mouse or touch), or tap a tile and then tap a target; keyboard works too. **Check** marks every placed tile right or wrong with a short explanation, **Reset** clears the board, **Show answer** fills it in. Nothing is saved.

Try it: `tools/puzzle-demo.html` (on GitHub Pages: `https://takisraphael-ops.github.io/knowledge-compendium/tools/puzzle-demo.html`). Each example there has a "Note source" toggle showing the exact block.

## Fence layout

```
:::puzzle
{ ...JSON object... }
<svg viewBox="0 0 640 360" ...>...</svg>      ← optional, slots mode only, must START on its own line
<svg viewBox="0 0 300 540" ...>...</svg>      ← optional phone map; also starts on its own line
:::
```

- The opening line is exactly `:::puzzle`; the block ends at the next line that is exactly `:::`. Don't put a line containing only `:::` inside.
- Everything before the first line starting with `<svg` is parsed with `JSON.parse` (strict JSON: double quotes, no trailing commas, no comments).
- The first SVG may instead be a JSON string in `"svg"`; the raw-line form is easier to write. A raw SVG line wins if both are present.
- An optional second `<svg>` is the phone map (see [Narrow map](#narrow-map-optional-phone-drawing) below). It may instead be a string in `"narrow": { "svg": "..." }`; a raw second SVG line wins if both are present.
- Both SVGs are passed through the same allow-list sanitiser as `:::diagram` (no scripts, event handlers, `style` attributes, external links or `foreignObject`). Use presentation attributes (`fill`, `stroke`, `font-size`…).
- Bad JSON or a schema error renders a small red "Puzzle could not be shown" box with the reason. The rest of the note still renders.
- All text is plain text (escaped). Markdown such as `**bold**` is not interpreted inside a puzzle.
- Search indexes only the puzzle's title, prompt and tile text, not the JSON or SVG.

## Common fields

| Field | Required | Notes |
| --- | --- | --- |
| `mode` | yes | `"slots"`, `"order"` or `"sort"`. |
| `title` | no | Short heading (≤120 chars). |
| `prompt` | no | The question / scenario (≤600 chars). |
| `tiles` | yes | 2–40 tiles: `{"id": "fw", "text": "Firewall"}`. A bare string `"22"` is shorthand for `{"id":"22","text":"22"}`. |
| `answer` | yes | Shape depends on mode (below). |
| `explain` | no | `{ id: "short reason" }` (≤400 chars each). Keys may be slot, bucket or tile ids. Unknown keys are ignored. |
| `debrief` | no | One closing line shown when the puzzle is solved or the answer is shown. Good for explaining a distractor. |
| `shuffle` | no | Default `true`: tiles start in a stable shuffled order that is never already correct. `false` keeps the list order. |

**Ids**: start with a letter or digit, then letters, digits, `_ . : -`; max 64 chars. Tile, slot and bucket ids must all be different from each other. Ids starting with `@` are reserved.

**Distractors**: any tile that doesn't appear in `answer` is a distractor. It is fine to leave it in the tray. Placing it is marked wrong.

## Mode `slots`: put labels in positions

Each slot holds one tile.

```json
{
  "mode": "slots",
  "title": "Place the devices on the network map",
  "prompt": "…",
  "tiles": [{"id": "fw", "text": "Firewall"}, {"id": "ids", "text": "IDS"}, {"id": "siem", "text": "SIEM"}],
  "slots": [
    {"id": "s-fw", "label": "Perimeter device", "x": 260, "y": 57, "w": 150, "h": 50},
    {"id": "s-ids", "label": "Off the SPAN port", "x": 30, "y": 190, "w": 150, "h": 50}
  ],
  "answer": {"s-fw": "fw", "s-ids": ["ids"]},
  "explain": {"s-ids": "An IDS is passive: it watches a copy of traffic from a SPAN port or tap."}
}
```

- **With a background SVG**: every slot needs `x`, `y`, `w`, `h` in the SVG's `viewBox` units (the SVG must have a `viewBox`, or give `"viewBox": "0 0 W H"` in the JSON). The block lays a drop target exactly over that rectangle. Draw a faint dashed box at the same spot in the SVG so the position reads well before anything is placed.
- **Without an SVG**: slots render as a labelled list (good for "match the port to the protocol"); `label` is then required.
- `label` describes the position ("Perimeter device", "SSH"). On a wide screen it is used for screen readers and the feedback list. On a narrow screen (< 520px of puzzle width), if there is no phone SVG, the map shows numbered markers and the tiles go into a numbered list of these labels under it. So write labels that describe *where*, not *what* (don't write "Firewall position").
- `answer` maps **every** slot id to a tile id, or a list of accepted tile ids (e.g. two identical "Web server" tiles that can go in either web slot: `{"w1": ["web1","web2"], "w2": ["web1","web2"]}`).
- Explanations: `explain[slotId]`, falling back to `explain[<first accepted tile>]`.
- Keep slots at least ~110×40 viewBox units in a 640-wide drawing (or ~130×40 in a 300-wide phone drawing), or tile text gets cramped. Up to 30 slots.

### Narrow map (optional phone drawing)

A slots puzzle with a background SVG can also ship a second, narrower drawing so phones can drop tiles straight onto the map. This follows the same idea as `:::diagram` (`kc-diagram-wide` viewBox 640 / `kc-diagram-narrow` viewBox 300): the wide SVG is for desktop, the narrow SVG is for a phone-width puzzle.

Add a `"narrow"` object and a second `<svg>` line:

```json
{
  "mode": "slots",
  "tiles": [{"id": "fw", "text": "Firewall"}],
  "slots": [
    {"id": "s-fw", "label": "Perimeter device", "x": 245, "y": 40, "w": 150, "h": 50}
  ],
  "narrow": {
    "slots": [
      {"id": "s-fw", "x": 75, "y": 90, "w": 150, "h": 44}
    ]
  },
  "answer": {"s-fw": "fw"}
}
```

```
<svg viewBox="0 0 640 360" ...>...</svg>
<svg viewBox="0 0 300 540" ...>...</svg>
```

- `narrow.slots` must list **every** slot id, each with `x`, `y`, `w`, `h` in the *narrow* SVG's viewBox units. Labels are reused from the wide slots.
- The narrow SVG may instead be `"narrow": { "svg": "<svg ...>", "slots": [ ... ] }`. A raw second `<svg>` line wins if both are present. `"narrow.viewBox"` can override a missing viewBox, the same way `"viewBox"` does for the wide drawing.
- When a valid narrow map is present, a puzzle narrower than 520px shows that map (with drop targets on it) and hides the numbered list. When it is absent, the current fallback is unchanged: the wide map stays on screen with numbered markers, and tiles are placed in the list underneath.
- If you include a second SVG or a `"narrow"` object, it must be complete (SVG + every slot's coordinates) or the puzzle renders the red error box. Leave both off to keep the fallback.

## Mode `order`: put items in sequence

```json
{
  "mode": "order",
  "title": "Incident response, in order",
  "tiles": [{"id": "prep", "text": "Preparation"}, {"id": "detect", "text": "Detection"}, {"id": "contain", "text": "Containment"}],
  "answer": ["prep", "detect", "contain"],
  "explain": {"detect": "Something unusual is noticed: an alert, a log entry or a user report."}
}
```

- `answer` is the full list of tile ids in the right order; it creates that many numbered steps.
- Optional `"positions": ["First", "Second", …]` renames the steps.
- Explanations are keyed by tile id (shown at the step where that tile belongs).

## Mode `sort`: sort into buckets

```json
{
  "mode": "sort",
  "title": "Sort the controls by category",
  "buckets": [{"id": "tech", "label": "Technical"}, {"id": "phys", "label": "Physical"}],
  "tiles": [{"id": "fwrules", "text": "Firewall rules"}, {"id": "bollards", "text": "Bollards"}],
  "answer": {"tech": ["fwrules"], "phys": ["bollards"]},
  "explain": {"tech": "Enforced by systems.", "bollards": "Protects the premises."}
}
```

- 2–8 buckets, each with `id` and `label`. A bucket holds any number of tiles.
- `answer` maps bucket id → list of tile ids. A tile can be in only one bucket.
- Grading is per tile. Explanations: `explain[tileId]`, falling back to `explain[bucketId]`.

## What Check shows

- A score ("4 of 6 correct. 2 still to fill.") and ✓/✗ on each placed tile.
- One feedback line per **placed** tile/slot with its explanation. Empty slots and unplaced tiles are not listed, so Check doesn't hand out answers for things not attempted. Note that an explanation is shown for a wrong placement too, so write it as the reason for the right answer.
- **Show answer** fills every position, marks all correct, lists every explanation and the `debrief`.

## Where to put puzzles

- Put a puzzle in the lead part of `expanded` (the "Explanation" box), not inside the `Practice` section, whose Q/A pairs feed flashcards.
- One to three puzzles per topic is plenty. Each must work on a 390px-wide phone: keep tile text short (≤ ~28 chars), and for maps keep ≤ 8 slots.

## Limits

40 tiles, 30 slots, 8 buckets; text 160 chars (tiles, labels), prompt/debrief 600, explanations 400, title 120. Longer text is trimmed with "…".
