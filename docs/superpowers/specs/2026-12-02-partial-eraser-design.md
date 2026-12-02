# Partial eraser for the whiteboard — design

Date: 2026-12-02
Status: approved 2026-12-02
Packages: `@ue-too/math`, `@ue-too/board` (`@ue-too/board/whiteboard`), `apps/examples`, and the home page of `ue-too-documentation`

## Intent

Today the whiteboard eraser deletes **whole shapes**. It samples points along
the drag, marks every shape within 6 screen pixels (drawn faded) and deletes
them all on release. You can't rub out part of a pen stroke: a stray squiggle
at the end of a word means losing the whole word.

The new eraser works like a real eraser on pen ink. It has a width; dragging it
sweeps a band, and every **pen stroke** the band passes over is cut where it
crosses the band's edge. The part inside is gone, the parts outside stay, and
this happens **live, while dragging**.

The owner's sketch shows the geometry: one eraser move, with width, sweeps a
capsule (a rectangle with a half-circle at each end). One pen stroke passes
through the capsule's rounded ends and another through its flat sides; the
four crossing points are where the strokes are cut.

## Decisions made by the owner

1. **Only pen strokes are erased.** Rectangles, ellipses, arrows, lines, text
   and sticky notes are ignored by the eraser — it neither cuts nor deletes
   them. They are deleted through Select + Delete (the key, or the new Delete
   button — decision 6).
2. **The eraser width is adjustable**: a setting in code (editor option and
   setter) and therefore a control in the UI.
3. **A stroke's own thickness is ignored.** Cuts happen where the stroke's
   centre line crosses the capsule's edge. (A stroke's round line cap may
   poke into the erased band by half its width; that's accepted.)
4. **Cutting is live**: the document changes on every pointer move during the
   drag, not on release.
5. **Approach A** (below): exact cuts per pointer move.
6. **Both toolbars get a Delete button** in the panel shown while shapes are
   selected. Today Delete is keyboard-only, and the eraser was the only way to
   delete a single shape on a phone or tablet; without the button, touch users
   could no longer remove one rectangle, arrow or note.

## Goals

- A pen stroke the eraser passes over is cut at the exact points where its
  centre line crosses the edge of the swept band; what's inside is removed;
  what's outside stays, looking exactly as before.
- One stroke can be cut into any number of pieces, by one drag or many.
- The whole drag, however many cuts it makes, is **one undo step**; Escape /
  tool switch / undo mid-drag reverts every cut of that drag.
- The width is set in code (`EditorOptions`, a setter, reported in
  `EditorState`) and from the UI in the examples app and the docs site's home
  page.
- The eraser shows its size: a circle outline that follows the pointer.
- Any selected shape can be deleted from the toolbar, without a keyboard.
- Stays within the 60 FPS budget on a busy board.

## Non-goals

- Erasing, cutting or deleting any shape type other than `pen`.
- Cutting by stroke outline (thickness-aware erasing).
- A "whole stroke" eraser mode alongside the new one.
- Keyboard shortcuts for the eraser width.
- Remembering the eraser width across page loads.
- Fixing `PointCal.getLineIntersection` (see Notes) — a separate `fix(math)`
  change.

## Anti-goals (would be a failure even if it technically works)

- Ragged or point-spacing-dependent cut ends (that's approach B, rejected).
- Surviving pieces that move, change style, or change stacking order relative
  to other shapes.
- A drag that leaves several undo steps, or an undo that restores only part of
  a drag.
- Strokes growing in point count just from being erased near (no resampling).
- The eraser silently deleting a rectangle, note or text the user brushed past.
- A touch user left with no way to delete a single shape.

## Approaches considered

**A. Exact cuts on every pointer move — chosen.**
Each pointer move sweeps one capsule from the previous pointer position to the
new one. Each nearby pen stroke is clipped against that capsule analytically:
every polyline segment is tested against the capsule's three convex parts (the
rectangle and the two end disks), the parameter intervals inside are united,
and the stroke is replaced by its outside runs. Cut points are exact.
Constant work per stroke segment touched.

**B. Resample strokes and delete points near the eraser — rejected.**
Less math, but cut ends are ragged and depend on point spacing, and strokes
grow much longer, undoing the pen's simplification on lift.

**C. Re-clip the original strokes against the whole drag path and commit on
release — rejected.** It can look live with an overlay preview, but the
document only changes on release, and the owner asked for live. It also does
more work per frame as the drag gets longer.

## Constraints

- Follow the layered architecture: geometry primitives with general use go in
  `@ue-too/math`; whiteboard-specific logic stays in `@ue-too/board`.
- Public APIs need JSDoc with `@group`/`@category` tags matching their
  package's conventions, and tests (Vitest).
- Strict TypeScript, no `any` in public interfaces. Prettier: 4 spaces, single
  quotes.
- Conventional commits scoped to package. This is a `feat` (minor) unless a
  public API is removed — see "Public API" below; the design avoids removing
  any.
- The docs site installs **published** `@ue-too/board` (currently `0.21.1`)
  from npm, so its UI change can only build once a board release containing
  this feature is published. The examples app uses the workspace package and
  can ship together with the library change.
- Records are immutable plain JSON; every edit goes through
  `WhiteboardDocument.put`/`remove` so saving, redraw and a later sync layer
  see the changes.

## How it works

### Geometry (new math helper)

`@ue-too/math` gains a segment–circle intersection helper (exact name and
return shape are the builder's call; it should fit next to
`PointCal.getLineIntersection`, e.g. returning the crossing points with their
`offset` `t` along the segment). It needs JSDoc and tests (tangent, both
crossings, one crossing with an end inside, fully inside, fully outside,
zero-length segment).

In `@ue-too/board` (a new module under `src/whiteboard/geometry/`), clipping a
polyline segment `A→B` against the capsule of eraser segment `P→Q` with
radius `r`:

- inside interval of `A→B` against disk(`P`, `r`) and disk(`Q`, `r`) — from
  the math helper;
- inside interval against the rectangle `P→Q` thickened by `r` — a
  four-half-plane clip (Liang–Barsky / Cyrus–Beck) using `PointCal` dot
  product and subtraction;
- union of the three intervals = the part of `A→B` inside the capsule.

A zero-length eraser move (`P = Q`, e.g. the press itself) is just the disk.

Applying it to a stroke: walk its segments, collect inside intervals, and
emit the outside runs as new point lists. Each run starts/ends at the exact
cut point (computed by interpolation), keeps every original point between, and
gains no other points. A single-point stroke (a dot) is removed when its point
is inside the capsule.

### Eraser tool (rewritten `editor/tools/eraser.ts`)

- **pointerDown**: `history.begin()`, then erase with the zero-length capsule
  at the press point.
- **pointerMove while pressed**: erase with the capsule from the last point to
  this one, then remember this one. Every pressed move counts (the old
  "only a drag sweeps" rule goes; re-erasing the same spot is harmless).
- **pointerUp**: `history.end()`.
- **cancel**: `history.cancel()` (reverts every cut of this drag).
- **Hover (mouse/pen, not pressed)**: only updates the cursor circle.

Per erase step: broad phase with `shapesNear` over the capsule's box, keep
only `type === 'pen'`, clip each. Strokes hidden under an opaque shape (a
sticky note, a solid-filled rectangle or ellipse) are cut too — the eraser
ignores stacking, as in Excalidraw and tldraw; protecting hidden ink would need
occlusion geometry per stroke and risk the frame budget (Claude's call).
Then, for a stroke that was cut, in one `doc.transact`:

- no pieces left → `remove` it;
- otherwise the **first piece keeps the original's id** (an update, so a sync
  peer sees an edit rather than delete + add), and further pieces get new ids
  (`createId`).

Every piece keeps the original's `x`, `y`, `rotation`, `seed` and `style`;
its `points` stay relative to the original's `x`, `y` and are passed through
`roundPoints` like the pen does on lift.

**Stacking order:** pieces must sit where the original sat. The first piece
keeps the original's `index`; further pieces get indices strictly between the
original's index and the next shape above it (`indexBetween`), in order.

Pieces cut earlier in the same drag are themselves cut by later moves; the
history step coalesces per id, so undo restores the original and removes all
intermediate pieces.

### Width setting (public API)

- `EditorOptions.eraserWidth?: number` — the eraser's width (diameter) in
  **screen (CSS) pixels**, so it looks the same size at every zoom; the
  capsule radius in world units is `eraserWidth / 2 / zoom`.
- `Editor.setEraserWidth(width: number): void` — changes it; emits state.
- `EditorState.eraserWidth: number` — reported to toolbars; included in the
  editor's state-change comparison.
- Default and limits: builder's call within reason (proposal: default 16,
  clamped to at least 1).

### Cursor

While the eraser is picked, the editor draws a thin circle outline of the
eraser's width centred on the pointer (constant on screen, like the selection
overlay; theme colour of the builder's choosing). Mouse and pen show it on
hover and while pressed; touch shows it only while pressed. It disappears when
the pointer leaves the canvas or the tool changes. Today `PointerInput`
forwards hover moves only for a mouse and the editor doesn't listen for the
pointer leaving the canvas, so both need small changes (pen hover forwarded
with `pressed: false`; a leave clears the circle). The OS cursor can stay
`crosshair` or be hidden — builder's call.

### UI

Both toolbars show an **eraser width** control while the eraser is picked, in
the place where the style panel appears for drawing tools (colours/sizes/fills
are hidden for the eraser). It offers three preset widths (proposal: 8, 16
and 32 screen px) drawn as dots of increasing size, with the current one
pressed, calling `editor.setEraserWidth`.

- **Examples app** (`apps/examples/src/whiteboard/main.ts`): add the control
  and i18n strings (`en`, `zh-TW`).
- **Docs site** (`ue-too-documentation`, `.vitepress/theme/canvas-home/WhiteboardDock.vue`
  and `whiteboard-labels.ts`, in `en`, `ja`, `zh-TW`): same control. Lands
  **after** a board release with this feature, together with the
  `@ue-too/board` version bump.

**Delete button.** In both toolbars, while shapes are selected the panel also
shows a Delete button that calls the existing public `editor.deleteSelection()`
(no new library API). Labels: en "Delete", ja "削除", zh-TW "刪除" (examples
app: `en`, `zh-TW`). Its icon must be distinguishable from the toolbar's Clear
button, which already uses a trash can. Because it needs nothing new from the
library, the docs-site Delete button can ship before the board release.

### Public API — nothing removed

`Editor.erasing` (the faded "marked" set) no longer has a use. It stays,
always empty, marked `@deprecated`, so this ships as a minor release rather
than a breaking one. `ToolOverlay` is internal (not exported), so its
`erasing` field can simply go. The painter's `faded` option stays (it's
harmless and generic).

### Docs and tests

- Rewrite `test/whiteboard/editor-eraser.test.ts` for the new behaviour:
  cut through the middle (two pieces), through an end (one piece), crossing
  the rounded end vs. the flat side, multiple crossings (3+ pieces), stroke
  fully inside removed, dot inside removed, non-pen shapes untouched, pieces
  keep style/seed/position and sit in the original's stacking slot, a whole
  drag is one undo step, cancel reverts, width changes the cut, width is in
  screen pixels (zoom changes world radius).
- Geometry unit tests for the capsule clip, including edge cases: a stroke
  segment tangent to an end disk, a segment collinear with the eraser, a
  segment with an endpoint exactly on the edge.
- A bench case in `bench/whiteboard.bench.ts`: an eraser drag across the busy
  board.
- Update the board README's whiteboard section and the eraser row of
  `docs/superpowers/specs/2026-11-16-whiteboard-design.md`.

## Left to the builder

- Exact names/signatures of the math helper and the board geometry module.
- Default eraser width, clamping, preset values (proposals above).
- Cursor colour and whether to hide the OS cursor.
- Epsilon handling: dropping slivers (e.g. pieces shorter than a fraction of
  a screen pixel) and treating near-tangent touches as no cut.
- Whether hover position lives in the existing `ToolOverlay` or a new field.
- The Delete button's icon and exact placement within the panel.

## Notes

- `PointCal.getLineIntersection` only checks that the crossing lies within
  the **first** segment, though its docs say both. The new code doesn't rely
  on it; fixing it is a separate `fix(math)` change.
- The old row in the whiteboard spec ("a tap erases the topmost hit") no
  longer holds: a tap now erases a disk of the eraser's width, cutting only pen
  strokes.
