# Partial Eraser Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the whiteboard's whole-shape eraser with one that live-cuts pen strokes along a band of adjustable width, and add a toolbar Delete button so touch users can still delete other shapes.

**Architecture:** A segment–circle helper goes in `@ue-too/math`. An internal board module (`geometry/erase.ts`) clips a pen polyline against one eraser move's capsule. The rewritten eraser tool applies those cuts to the document on every pointer move, inside one history step. The editor gains an eraser-width setting, reports it in `EditorState`, and draws a cursor circle. Both toolbars get an eraser-width control and a Delete button.

**Tech Stack:** TypeScript (strict), Bun, Nx, bun test (Vitest-style API), `@ue-too/being` state machines, Vue 3 (docs site), vanilla DOM (examples app).

**Spec:** `docs/superpowers/specs/2026-12-02-partial-eraser-design.md`

## Global Constraints

- Only `type === 'pen'` shapes are cut or removed by the eraser; every other shape type is never touched by it.
- Cuts are where the stroke's **centre line** crosses the capsule's edge; stroke thickness is ignored.
- The document changes live, on every pressed pointer move; a whole press-to-release is **one undo step**; cancel reverts every cut of the gesture.
- Eraser width is a diameter in **screen (CSS) pixels**; world radius = `eraserWidth / 2 / zoom`. Default `16`, clamped to at least `1`, non-finite input ignored. UI presets: `8`, `16`, `32`.
- Pieces keep the original's `x`, `y`, `rotation`, `seed`, `style`; the first piece keeps the original's `id` and `index`; further pieces get new ids and indices strictly between the original's index and the next shape above it.
- No resampling: a piece holds its cut points plus the original vertices between them, nothing else; points pass through `roundPoints`.
- Nothing public is removed. `Editor.erasing` stays, always empty, `@deprecated`. Commits are `feat`, not `feat!`.
- Prettier: 4 spaces, single quotes, trailing comma `es5` (docs site keeps its own 2-space, no-semicolon style). Strict TS, no `any` in public interfaces. Public APIs get JSDoc (`@group` for board, `@category` for math functions).
- Run tasks from the repo root via Nx: `bunx nx test <project> -- <file>`.
- Commits in `ue-too` end with the session's attribution trailer; branch `claude/laughing-hypatia-k4k2vj` in both repos.

## Review Focus

1. **Erasing along a stroke** (eraser path collinear with a straight stroke): only the covered part goes; no NaN, no stray zero-length pieces → Task 2 test `a stroke along the eraser path loses exactly the covered part`.
2. **Scrubbing back and forth over the same spot**: piece ends lying exactly on an earlier capsule's edge must not be re-cut into slivers or gain points → Task 4 test `scrubbing over a cut adds no pieces or points`.
3. **Repeated consecutive points** in a stroke (zero-length segments): no NaN, no crash → Task 2 test `repeated points don't produce NaN`.
4. **A remote change mid-drag** (a stroke removed by `applyRemote` while erasing): the eraser must not resurrect it or throw → Task 4 test `a stroke removed remotely mid-drag stays removed`.
5. **Undo pressed mid-drag**: every cut of the open gesture is reverted and nothing is left half-cut → Task 4 test `undo mid-drag restores every stroke`.

---

### Task 1: Segment–circle intersections in `@ue-too/math`

**Files:**
- Modify: `packages/math/src/index.ts` (new exported function after `PointCal`, near `normalizeAngleZero2TwoPI`)
- Test: `packages/math/test/index.test.ts`

**Interfaces:**
- Produces: `export function segmentCircleIntersections(start: Point, end: Point, center: Point, radius: number): { intersection: Point; offset: number }[]` — crossings of the segment with the circle, `offset` ∈ [0, 1] along the segment, sorted ascending. Tangent → one entry. Zero-length segment or `radius <= 0` → `[]`. JSDoc with `@category Geometric Calculations` and an `@example`.

- [ ] **Step 1: Write the failing tests** in a new `describe('segmentCircleIntersections', …)`:

```ts
const c = { x: 0, y: 0 };
const s = (ax: number, ay: number, bx: number, by: number, r = 5) =>
    segmentCircleIntersections({ x: ax, y: ay }, { x: bx, y: by }, c, r);

test('a segment through the circle crosses twice, in order', () => {
    const hits = s(-10, 0, 10, 0);
    expect(hits.map(h => h.offset)).toEqual([0.25, 0.75]);
    expect(hits[0]!.intersection).toEqual(expect.objectContaining({ x: -5, y: 0 }));
    expect(hits[1]!.intersection).toEqual(expect.objectContaining({ x: 5, y: 0 }));
});
test('starting inside crosses once', () => {
    expect(s(0, 0, 10, 0).map(h => h.offset)).toEqual([0.5]);
});
test('fully inside or fully outside crosses nowhere', () => {
    expect(s(-1, 0, 1, 0)).toEqual([]);
    expect(s(-10, 10, 10, 10)).toEqual([]);
});
test('a tangent touches once', () => {
    const hits = s(-10, 5, 10, 5);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.offset).toBeCloseTo(0.5);
});
test('a zero-length segment or a non-positive radius crosses nowhere', () => {
    expect(s(5, 0, 5, 0)).toEqual([]);
    expect(s(-10, 0, 10, 0, 0)).toEqual([]);
});
```

- [ ] **Step 2: Run and see them fail**

Run: `bunx nx test math -- test/index.test.ts`
Expected: FAIL — `segmentCircleIntersections` is not exported.

- [ ] **Step 3: Implement `segmentCircleIntersections`** — solve `|start + t(end − start) − center|² = r²` for `t`, keep roots in [0, 1]; discriminant exactly 0 → one root; build `intersection` with `PointCal.linearInterpolation`.

- [ ] **Step 4: Run and see them pass**

Run: `bunx nx test math`
Expected: PASS (all math tests).

- [ ] **Step 5: Commit**

```bash
git add packages/math/src/index.ts packages/math/test/index.test.ts
git commit -m "feat(math): add segmentCircleIntersections"
```

---

### Task 2: Clip a pen polyline against an eraser capsule

**Files:**
- Create: `packages/board/src/whiteboard/geometry/erase.ts` (internal — **not** added to `src/whiteboard/index.ts`)
- Test: `packages/board/test/whiteboard/erase.test.ts`

**Interfaces:**
- Consumes: `segmentCircleIntersections` (Task 1); `PointCal.getLineIntersection`, `PointCal.linearInterpolation` from `@ue-too/math`; `PointPair` from `./simplify`; `Box` from `./box`.
- Produces:
  - `export interface Capsule { from: Point; to: Point; radius: number }`
  - `export function insideCapsule(p: Point, capsule: Capsule): boolean` — distance from `p` to segment `from→to` is **strictly** less than `radius`.
  - `export function capsuleBox(capsule: Capsule): Box` — the segment's box grown by `radius`.
  - `export function cutPolyline(points: PointPair[], capsule: Capsule, minLength: number): PointPair[][] | null` — `null` when no part of the polyline is inside (untouched); otherwise the outside runs (possibly `[]` when all of it is inside). Runs shorter than `minLength` (total length) are dropped. A one-point polyline returns `[]` when its point is inside, else `null`.

- [ ] **Step 1: Write the failing tests.** Shared capsule `C = { from: { x: 100, y: 0 }, to: { x: 100, y: 100 }, radius: 8 }`, `minLength` `0.5` unless stated; compare coordinates with `toBeCloseTo` (a small `expectRuns(actual, expected)` helper is fine).

| Test name | Input | Expected |
| --- | --- | --- |
| `returns null when the stroke misses` | `[[0,200],[200,200]]` | `null` |
| `cuts through the flat sides` | `[[0,50],[200,50]]` | `[[[0,50],[92,50]], [[108,50],[200,50]]]` |
| `cuts through a rounded end` | `[[0,-4],[200,-4]]` | `[[[0,-4],[93.072,-4]], [[106.928,-4],[200,-4]]]` (100 ± √48) |
| `keeps outside vertices and adds none` | `[[0,50],[50,60],[100,50],[150,40],[200,50]]` | two runs of 3 points each; first starts `[0,50],[50,60]`, last ends `[150,40],[200,50]`; `[100,50]` is in neither |
| `removes a stroke lying fully inside` | `[[98,40],[102,60]]` | `[]` |
| `removes a dot inside, leaves a dot outside` | `[[100,50]]` / `[[0,0]]` | `[]` / `null` |
| `a zigzag crossing four times keeps four runs` | `[[90,0],[110,20],[90,40],[110,60]]` | 4 runs |
| `a tangent touch is no cut` | `[[0,-8],[200,-8]]` | `null` |
| `an endpoint exactly on the edge is no cut` | `[[0,50],[92,50]]` | `null` |
| `a zero-length capsule is a disk` | capsule `from = to = {100,50}`, `[[0,50],[200,50]]` | `[[[0,50],[92,50]], [[108,50],[200,50]]]` |
| `drops runs shorter than minLength` | `[[91.8,50],[200,50]]` | `[[[108,50],[200,50]]]` |
| `a stroke along the eraser path loses exactly the covered part` | `[[100,-50],[100,150]]` | `[[[100,-50],[100,-8]], [[100,108],[100,150]]]` |
| `repeated points don't produce NaN` | `[[0,50],[0,50],[200,50]]` | 2 runs, every coordinate finite |

Plus `insideCapsule` (`{100,50}` inside, `{92,50}` not) and `capsuleBox(C)` equals `{ x: 92, y: -8, w: 16, h: 116 }`.

- [ ] **Step 2: Run and see them fail**

Run: `bunx nx test board -- test/whiteboard/erase.test.ts`
Expected: FAIL — module `geometry/erase` not found.

- [ ] **Step 3: Implement `erase.ts`.** The capsule's boundary is its two long sides plus two arcs, so collect candidate breakpoints per segment and let a midpoint test decide; extra breakpoints only subdivide, so `getLineIntersection` testing only the first segment's bounds is harmless here:

```ts
// For each polyline segment A→B:
//   ts = {0, 1}
//     ∪ offsets of segmentCircleIntersections(A, B, from, r)
//     ∪ offsets of segmentCircleIntersections(A, B, to, r)
//     ∪ getLineIntersection(A, B, side1a, side1b).offset   // sides: from/to ± r·normal
//     ∪ getLineIntersection(A, B, side2a, side2b).offset   // (skip sides when from = to)
//   sort ts; for each consecutive (t0, t1) with t1 > t0:
//     inside = insideCapsule(lerp(A, B, (t0 + t1) / 2))
//   outside sub-interval → extend the current run (start a run at lerp(t0) if none open)
//   inside sub-interval  → close the open run at lerp(t0); mark "touched"
// Original vertices join a run only as the end of an outside sub-interval.
// Not touched → null. Otherwise drop runs with < 2 points or length < minLength.
```

- [ ] **Step 4: Run and see them pass**

Run: `bunx nx test board -- test/whiteboard/erase.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/board/src/whiteboard/geometry/erase.ts packages/board/test/whiteboard/erase.test.ts
git commit -m "feat(board): clip pen strokes against an eraser capsule"
```

---

### Task 3: Eraser width setting on the editor

**Files:**
- Modify: `packages/board/src/whiteboard/editor/editor.ts` (`EditorOptions`, `EditorState`, `sameState`, constructor, `setEraserWidth`, `computeState`, `createServices`)
- Modify: `packages/board/src/whiteboard/editor/tool-context.ts` (`ToolServices`, `ToolOverlay`)
- Modify: `packages/board/src/whiteboard/index.ts` (export `DEFAULT_ERASER_WIDTH`)
- Test: `packages/board/test/whiteboard/editor-eraser.test.ts` (new `describe('eraser width', …)`), `packages/board/test/whiteboard/public-api.test.ts`

**Interfaces:**
- Produces:
  - `export const DEFAULT_ERASER_WIDTH = 16` (in `editor.ts`, `@group Whiteboard Editor`, exported from the whiteboard index).
  - `EditorOptions.eraserWidth?: number` — screen px diameter.
  - `EditorState.eraserWidth: number`; `sameState` compares it.
  - `Editor.setEraserWidth(width: number): void` — non-finite ignored, else `Math.max(1, width)`; emits.
  - `ToolServices.eraserWidth(): number`.
  - `ToolOverlay.eraser: Point | null` (world point of the cursor circle; `null` at start). `switchTool` sets it to `null`. `ToolOverlay.erasing` stays until Task 4, so the old eraser keeps working between commits.

- [ ] **Step 1: Write the failing tests**

```ts
describe('eraser width', () => {
    it('defaults to 16 screen pixels', () => {
        expect(makeEditor().editor.getState().eraserWidth).toBe(16);
    });
    it('takes a width from the options', () => {
        expect(makeEditor({ eraserWidth: 24 }).editor.getState().eraserWidth).toBe(24);
    });
    it('setEraserWidth updates the state and tells listeners once', () => {
        const { editor } = makeEditor();
        const seen: number[] = [];
        editor.subscribe(s => seen.push(s.eraserWidth));
        editor.setEraserWidth(32);
        expect(seen).toEqual([32]);
    });
    it('clamps to at least 1 and ignores non-finite widths', () => {
        const { editor } = makeEditor();
        editor.setEraserWidth(0);
        expect(editor.getState().eraserWidth).toBe(1);
        editor.setEraserWidth(-5);
        expect(editor.getState().eraserWidth).toBe(1);
        editor.setEraserWidth(Number.NaN);
        expect(editor.getState().eraserWidth).toBe(1);
    });
});
```

In `public-api.test.ts` add `'DEFAULT_ERASER_WIDTH'` to `PUBLIC` (editor group).

- [ ] **Step 2: Run and see them fail**

Run: `bunx nx test board -- test/whiteboard/editor-eraser.test.ts test/whiteboard/public-api.test.ts`
Expected: FAIL — `eraserWidth` undefined, `setEraserWidth` not a function, export missing.

- [ ] **Step 3: Implement the setting** as listed under Interfaces. The constructor applies `options.eraserWidth` through the same clamp (non-finite → default).

- [ ] **Step 4: Run and see the new tests pass**

Run: `bunx nx test board -- test/whiteboard/editor-eraser.test.ts test/whiteboard/public-api.test.ts`
Expected: PASS, including the existing eraser tests (the old eraser is untouched so far).

- [ ] **Step 5: Commit**

```bash
git add packages/board/src/whiteboard packages/board/test/whiteboard/editor-eraser.test.ts packages/board/test/whiteboard/public-api.test.ts
git commit -m "feat(board): add an adjustable eraser width to the whiteboard editor"
```

---

### Task 4: The eraser cuts pen strokes live

**Files:**
- Modify (rewrite): `packages/board/src/whiteboard/editor/tools/eraser.ts`
- Modify: `packages/board/src/whiteboard/editor/tool-context.ts` (delete `ToolOverlay.erasing`; `ToolOverlay` isn't exported), `packages/board/src/whiteboard/editor/editor.ts` (`erasing` getter, `draw`'s `faded`, `switchTool`)
- Test (rewrite `describe('the eraser')`): `packages/board/test/whiteboard/editor-eraser.test.ts`
- Modify: `packages/board/test/whiteboard/busy-board.test.ts` (the broad-phase test)
- Modify: `packages/board/README.md` (whiteboard section), `docs/superpowers/specs/2026-11-16-whiteboard-design.md` (Eraser row, "Hand, Pen and Eraser stay picked" stays)

**Interfaces:**
- Consumes: `cutPolyline`, `capsuleBox`, `Capsule` (Task 2); `ToolServices.eraserWidth()`, `ToolOverlay.eraser` (Task 3); `createId`, `indexBetween`, `roundPoints`, `history.begin/end/cancel`.
- Produces:
  - `createEraserTool(context: ToolContext): ToolMachine<EraserStates>` with the same states `'IDLE' | 'ERASING'`.
  - `Editor.erasing` returns a shared empty `ReadonlySet<string>`, JSDoc `@deprecated The eraser cuts pen strokes live and marks nothing; always empty.` `draw` no longer passes `faded`; `switchTool` no longer clears `erasing`.

Behaviour (spec "Eraser tool"): `pointerDown` → `history.begin()`, erase the zero-length capsule at the press → `ERASING`. `pointerMove` while `ERASING` (every move, dragging or not) → erase the capsule `last → world`. `pointerUp` → `history.end()` → `IDLE`. `cancel` → `history.cancel()` → `IDLE`. Also keep `ctx.overlay.eraser` at the pointer's world point during the press (Task 5 adds hover/leave). One erase step = `doc.transact` over `shapesNear(capsuleBox)` filtered to pens; each stroke clipped in its own coordinates (capsule minus `x`, `y`) with `minLength = 0.5 / zoom`; `null` → skip; `[]` → `remove`; else first run → `put` with the original id, other runs → new ids with indices from `indexBetween(prev, above)` where `above` is the index of the next shape above the original in `doc.all()` (or `null`).

- [ ] **Step 1: Write the failing tests.** Helper: `const stroke = () => pen('p', { x: 0, y: 50, points: [[0, 0], [200, 0]], index: 'a1' });` and `eraserOn([stroke()])`. Pieces are read in stacking order with `editor.document.all()`. Default width 16 → radius 8 at zoom 1, where client = world in tests.

| Test name | Gesture | Assertions |
| --- | --- | --- |
| `a drag across a stroke cuts it in two` | `drag` (100,0)→(100,100) | two pens; `p` points ≈ `[[0,0],[92,0]]`; the other ≈ `[[108,0],[200,0]]` |
| `cutting happens while dragging, before release` | `input.down(100,0)`, `move(100,60)` | `document.size === 2` before `up` |
| `cutting through an end leaves one piece` | `drag` (195,0)→(195,100) | one pen `p`, points ≈ `[[0,0],[187,0]]` |
| `one drag can cut a stroke many times, as one undo step` | `dragPath` (50,0)→(50,100)→(150,100)→(150,0) | 3 pens; `undo()` → only `p`, `toEqual(stroke())`; `redo()` → 3 pens |
| `a tap erases a disk` | `wait(); click(editor, { x: 100, y: 50 })` | 2 pens ≈ `[0..92]`, `[108..200]` |
| `a stroke or dot fully inside is removed` | strokes `pen('s', {x:96,y:50,points:[[0,0],[8,0]]})`, `pen('d', {x:100,y:50,points:[[0,0]]})`; `wait(); click(editor, { x: 100, y: 50 })` | document empty |
| `other shapes are never touched` | `rect`, `ellipse`, `line`, `arrow`, `note`, `text` under the drag (100,0)→(100,100) | document records unchanged (`toEqual`), `history.canUndo === false` |
| `ink under a note is still cut` | `stroke()` with a `note` above it covering x 50–150 | `p` cut into 2 pieces; note unchanged |
| `pieces keep style, seed and position, and stay in the stroke's stacking slot` | `rect('below',{index:'a0'})`, `stroke()` (index `a1`, red, size `l`, seed 7), `rect('above',{index:'a2'})`; cut | ids in order `['below','p',<new>,'above']`; new piece has `x:0,y:50,seed:7,style` of `p`, an id ≠ `p` |
| `cancel reverts every cut` | `down`, `move` across, `input.cancel()` | only `p`, `toEqual(stroke())`; `canUndo === false` |
| `missing everything changes nothing` | `drag` at y=300 | unchanged; `canUndo === false` |
| `a wider eraser cuts more` | `eraserOn([stroke()], { eraserWidth: 40 })` | pieces ≈ `[0..80]`, `[120..200]` |
| `the width is in screen pixels` | `board.camera.setZoomLevel(2)`; stroke placed through `editor.toWorld` of the drag's midpoint | gap between pieces ≈ 8 world units (radius 16/2/2 = 4 each side) |
| `scrubbing over a cut adds no pieces or points` | after the first cut, `dragPath` back and forth over x=100 ten times in one gesture | still 2 pens, same point counts as after the first pass |
| `a stroke removed remotely mid-drag stays removed` | `down`, `move` (cuts), `document.applyRemote({added:[],updated:[],removed:[<every pen>],source:'remote'})`, keep moving, `up` | no pen with those ids reappears; no throw |
| `undo mid-drag restores every stroke` | `down`, `move` across, `editor.undo()` | only `p`, `toEqual(stroke())` |
| `erasing is always empty (deprecated)` | any cut | `editor.erasing.size === 0` during and after |

Extend `eraserOn` to take extra options: `eraserOn(shapes, options?: Partial<EditorOptions>)`.

In `busy-board.test.ts`, rewrite `the broad phase still finds what a stroke touches`: subscribe to the document, drag `mouse(-5, 960)` → `mouse(250, 960)` (pen row, `s200`–`s202`), and expect every changed id (updated + removed + added originals) to belong to a pen shape, including `s200` and `s201`, and none outside row 8 (`s200`–`s224`). Keep `an eraser stroke moving 100 px per event fits the frame budget` unchanged (6 ms median): it now times cutting, and it is how this plan meets the spec's "bench case" — `bench/whiteboard.bench.ts` only times rendering, while this test already times eraser moves on the same busy board.

- [ ] **Step 2: Run and see them fail**

Run: `bunx nx test board -- test/whiteboard/editor-eraser.test.ts test/whiteboard/busy-board.test.ts`
Expected: FAIL — the eraser still deletes whole shapes.

- [ ] **Step 3: Rewrite `eraser.ts`** per the behaviour above; update its JSDoc to describe cutting.

- [ ] **Step 4: Run and see them pass**

Run: `bunx nx test board -- test/whiteboard/editor-eraser.test.ts test/whiteboard/busy-board.test.ts`
Expected: PASS, including the 6 ms frame-budget test.

- [ ] **Step 5: Update the docs.** README whiteboard section: the eraser cuts pen strokes along a band of adjustable width (`eraserWidth`, `setEraserWidth`), live, one undo step; other shapes are deleted with Select + Delete. In the whiteboard spec's tool table, Eraser row: `drag cuts pen strokes along a band of the eraser's width, live, as one undo step; a tap erases a disk; other shapes are untouched` with a note pointing to `2026-12-02-partial-eraser-design.md`.

- [ ] **Step 6: Run the whole board suite**

Run: `bunx nx test board`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add packages/board/src/whiteboard/editor/tools/eraser.ts packages/board/test/whiteboard packages/board/README.md
git add -f docs/superpowers/specs/2026-11-16-whiteboard-design.md
git commit -m "feat(board): the whiteboard eraser cuts pen strokes live"
```

---

### Task 5: Cursor circle, pen hover and pointer leave

**Files:**
- Modify: `packages/board/src/whiteboard/editor/events.ts` (`ToolEvents`)
- Modify: `packages/board/src/whiteboard/editor/pointer-input.ts` (hover for pen, `leave`)
- Modify: `packages/board/src/whiteboard/editor/editor.ts` (`pointerleave` listener, `draw`)
- Modify: `packages/board/src/whiteboard/editor/tools/eraser.ts` (hover/leave/exit)
- Modify: `packages/board/src/whiteboard/render/overlay.ts` (`drawEraserCursor`)
- Test: `packages/board/test/whiteboard/pointer-input.test.ts`, `packages/board/test/whiteboard/editor-eraser.test.ts`, `packages/board/test/whiteboard/public-api.test.ts`

**Interfaces:**
- Consumes: `ToolOverlay.eraser`, `EditorState.eraserWidth` (Task 3).
- Produces:
  - `ToolEvents.pointerLeave: {}`.
  - `PointerInput.leave(s: PointerSample): void` — dispatches `pointerLeave` only when no press is under way; ignored otherwise.
  - `PointerInput.move` forwards hover moves (`pressed: false`) for `pointerType` `'mouse'` **and** `'pen'` (touch still never hovers).
  - `export function drawEraserCursor(ctx: CanvasRenderingContext2D, cursor: { center: Point; radius: number; zoom: number }, theme: WhiteboardTheme): void` in `overlay.ts` (public via `export *`; add `'drawEraserCursor'` to `PUBLIC`) — one `arc(center.x, center.y, radius, 0, 2π)` stroked in `theme.selection` at `1 / zoom` line width.
  - Eraser tool: `IDLE` `pointerMove` (hover) sets `overlay.eraser`; `pointerLeave` clears it; `pointerUp` with `pointerType === 'touch'` clears it; state `exit` clears it.
  - `Editor.draw`: when `tool === 'eraser'` and `overlay.eraser` is set, calls `drawEraserCursor` with radius `eraserWidth / 2 / zoom`, after shapes and before the selection overlay.

- [ ] **Step 1: Write the failing tests**
  - `pointer-input.test.ts`: `pen hover moves report pressed: false` (a `pointerType: 'pen'` move with no press dispatches `pointerMove` with `pressed: false`); `leave reports pointerLeave when nothing is pressed`; `leave during a press reports nothing`. Keep `touch moves without a press are not hovers` as is.
  - `editor-eraser.test.ts`, `describe('eraser cursor')`, each on an empty document and drawing into `fakeContext()` (`ctx.called('arc')`):
    - `hovering shows a circle of the eraser's width` → hover `mouse(100, 50)`; one `arc` with args `[100, 50, 8, 0, 2 * Math.PI]`.
    - `the circle keeps its size on screen when zoomed` → `setZoomLevel(2)`; radius arg `4`.
    - `leaving the canvas hides it` → hover then `input.leave(mouse(100, 50))`; no `arc`.
    - `a finger shows it only while pressed` → `touch` down + move: one `arc`; after `up`: none.
    - `other tools show no circle` → pen tool, hover: no `arc`.
    - `setEraserWidth resizes it` → `setEraserWidth(32)`, hover: radius `16`.

- [ ] **Step 2: Run and see them fail**

Run: `bunx nx test board -- test/whiteboard/pointer-input.test.ts test/whiteboard/editor-eraser.test.ts test/whiteboard/public-api.test.ts`
Expected: FAIL — no `leave`, no `arc` calls, `drawEraserCursor` missing.

- [ ] **Step 3: Implement** the Interfaces above; the editor's `listen` adds `canvas.addEventListener('pointerleave', e => this.input.leave(sample(e)))` and removes it in cleanup. The OS cursor stays `crosshair`.

- [ ] **Step 4: Run and see them pass, then the whole suite**

Run: `bunx nx test board`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/board/src/whiteboard packages/board/test/whiteboard
git commit -m "feat(board): show the eraser's size as a circle under the pointer"
```

---

### Task 6: Examples app — eraser width control and Delete button

**Files:**
- Modify: `apps/examples/src/whiteboard/main.ts`
- Modify: `apps/examples/src/i18n/en.ts`, `apps/examples/src/i18n/zh-TW.ts`

**Interfaces:**
- Consumes: `editor.setEraserWidth`, `EditorState.eraserWidth` (Task 3), `editor.deleteSelection()` (existing).

UI rules (in `render(state)`):
- Eraser picked → panel visible, showing only three width buttons (`ERASER_WIDTHS = [8, 16, 32]`, each a dot of diameter `4`, `7`, `10` px; `aria-pressed` when `state.eraserWidth` equals it). Colours/sizes/fills hidden.
- Shapes selected → after the existing options, a separator and a **Delete** button calling `editor.deleteSelection()`, icon `<path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z"/><path d="m18 9-6 6M12 9l6 6"/>` (backspace key — distinct from Clear's trash can).
- i18n keys: `whiteboard.eraserSize` (panel label while erasing) en `Eraser size` / zh-TW `橡皮擦大小`; `whiteboard.eraser.8|16|32` en `Small eraser` / `Medium eraser` / `Large eraser`, zh-TW `小橡皮擦` / `中橡皮擦` / `大橡皮擦`; `whiteboard.delete` en `Delete`, zh-TW `刪除`.

- [ ] **Step 1: Implement** the rules above.
- [ ] **Step 2: Build**

Run: `bunx nx build examples`
Expected: build succeeds with no TypeScript errors.

- [ ] **Step 3: Check it in a browser.** Serve with `bun run dev:examples`, open the whiteboard page in Playwright (Chromium is preinstalled), and screenshot: (a) eraser picked — panel shows three width dots, `16` pressed; (b) clicking `32`, then hovering — a larger circle; (c) a pen stroke drawn and erased across — two pieces; (d) a rectangle selected — Delete visible; clicking it removes the rectangle.

- [ ] **Step 4: Commit**

```bash
git add apps/examples/src/whiteboard/main.ts apps/examples/src/i18n/en.ts apps/examples/src/i18n/zh-TW.ts
git commit -m "feat(examples): eraser size control and a Delete button on the whiteboard"
```

---

### Task 7: Docs site — Delete button (ships now, on `@ue-too/board` 0.21.1)

Repo: `/home/user/ue-too-documentation`, branch `claude/laughing-hypatia-k4k2vj`.

**Files:**
- Modify: `.vitepress/theme/canvas-home/WhiteboardDock.vue`
- Modify: `.vitepress/theme/canvas-home/whiteboard-labels.ts`, `whiteboard-labels.test.ts`
- Modify: `.vitepress/theme/canvas-home/dock-icons.ts` (`DockIcon` gains `'delete'`, same path as Task 6)

**Interfaces:**
- Consumes: `editor.deleteSelection()` (already in 0.21.1).
- Produces: `WhiteboardLabels.delete: string` — en `Delete`, ja `削除`, zh-TW `刪除`.

- [ ] **Step 1: Write the failing test** — add `'delete'` to the key list in `every locale names every tool, colour, size and fill`.
- [ ] **Step 2: Run and see it fail**

Run: `bun test ./.vitepress/theme/canvas-home/whiteboard-labels.test.ts`
Expected: FAIL — `labels.delete` undefined.

- [ ] **Step 3: Implement** the labels, the icon, and in the style panel `<template v-if="state.selection.length > 0">` a separator plus a `wb-option` button with `aria-label`/`title` `labels.delete`, `data-testid="wb-delete"`, calling `editor.deleteSelection()`.
- [ ] **Step 4: Run tests and the home page check**

Run: `bun test` then `bun run test:home:page`
Expected: PASS; on the home page, selecting a shape shows Delete, and clicking it removes the shape.

- [ ] **Step 5: Commit**

```bash
git add .vitepress/theme/canvas-home
git commit -m "feat: a Delete button for selected shapes on the home page whiteboard"
```

---

### Task 8: Docs site — eraser width control (after the board release)

**Blocked until** a `@ue-too/board` release containing Tasks 1–5 is published via the "Publish to NPM" workflow (expected `0.22.0`). Do not start before then.

**Files:**
- Modify: `package.json` (`"@ue-too/board": "<released version>"`), `bun.lock`
- Modify: `.vitepress/theme/canvas-home/WhiteboardDock.vue`, `whiteboard-labels.ts`, `whiteboard-labels.test.ts`

**Interfaces:**
- Consumes: `editor.setEraserWidth`, `EditorState.eraserWidth`.
- Produces: `WhiteboardLabels.eraserSize: string` (en `Eraser size`, ja `消しゴムの大きさ`, zh-TW `橡皮擦大小`) and `WhiteboardLabels.eraserWidths: Record<8 | 16 | 32, string>` (en `Small eraser` / `Medium eraser` / `Large eraser`; ja `小さい消しゴム` / `中くらいの消しゴム` / `大きい消しゴム`; zh-TW `小橡皮擦` / `中橡皮擦` / `大橡皮擦`).

UI rule: `showPanel` also when `state.tool === 'eraser'`; then the panel's `aria-label` is `labels.eraserSize` and it shows only the three width buttons (dots `4`, `7`, `10` px; pressed when equal to `state.eraserWidth`) calling `editor.setEraserWidth`.

- [ ] **Step 1: Bump** `@ue-too/board` and `bun install`.
- [ ] **Step 2: Write the failing test** — every locale has `eraserSize` and all three `eraserWidths`.
- [ ] **Step 3: Run and see it fail** — `bun test ./.vitepress/theme/canvas-home/whiteboard-labels.test.ts`.
- [ ] **Step 4: Implement** the UI rule.
- [ ] **Step 5: Run** `bun test` and `bun run test:home:page`; expected PASS, and on the home page picking the eraser shows the width panel, and erasing across a pen stroke splits it.
- [ ] **Step 6: Commit**

```bash
git add package.json bun.lock .vitepress/theme/canvas-home
git commit -m "feat: eraser size control on the home page whiteboard (@ue-too/board <version>)"
```
