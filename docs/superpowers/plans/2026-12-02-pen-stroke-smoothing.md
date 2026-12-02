# Pen Stroke Smoothing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Round the stiff joins of quickly drawn pen strokes while drawing, keep sharp corners, store the smoothed points, and never change a stroke when the pen lifts.

**Architecture:** A pure internal module `geometry/smooth.ts` turns pointer samples into a smoothed polyline with a centripetal Catmull–Rom curve, leaving corners and short segments alone. The pen tool keeps its raw samples and stores the smoothed polyline, recomputing only the last two segments per pointer move. Rendering, the eraser, the document model and the snapshot format are unchanged.

**Tech Stack:** TypeScript (strict), Bun, Nx, bun test (Vitest-style API).

**Spec:** `docs/superpowers/specs/2026-12-02-pen-stroke-smoothing-design.md`

## Global Constraints

- Corners drawn on purpose stay sharp: a sample where the stroke turns by at least **60°** (`Math.PI / 3`) is a corner; the curve passes through it with a one-sided tangent on each side.
- The curve is centripetal Catmull–Rom (alpha 0.5) and passes through every pointer sample.
- Only segments at least **4 screen px** long get curve points; the stored polyline stays within **0.25 screen px** of the curve. All thresholds are screen px at the zoom the stroke is drawn at (world = px / zoom).
- No curve is recomputed when the pen lifts; on lift the existing simplification runs as today (`simplifyPoints` at 0.5 screen px, then `roundPoints`), so the finished stroke stays within 0.5 screen px of the live one.
- `geometry/smooth.ts` is internal: not exported from `src/whiteboard/index.ts` (public-api.test.ts pins the surface).
- Existing strokes, the renderer (`render/sketch.ts` `penOps`), the eraser, `PenShape` and snapshots are untouched.
- Prettier 4 spaces / single quotes / trailing comma es5; strict TS; conventional commits scoped `board`; commit trailers per session.

## Review Focus

1. **Hairpin / back-and-forth input** (180° turn, or jitter near a stop): must not loop or overshoot; it is a corner and stays straight → Task 1 test `a hairpin turn stays a sharp point`.
2. **Repeated samples** (zero-length segments): no NaN, no crash → Task 1 test `repeated samples stay finite`.
3. **Slow, dense drawing**: short segments are stored exactly as sampled (no wobble added) → Task 1 test `short segments are left alone`.
4. **Long strokes**: per-move cost must not grow with stroke length beyond the existing point copy → Task 2 test `a long stroke stays cheap per move`.
5. **Lift right after a fast curve** (the last segment is one-sided): no visible change on lift → Task 2 test `the stroke doesn't change when the pen lifts`.

---

### Task 1: Smoothing geometry

**Files:**
- Create: `packages/board/src/whiteboard/geometry/smooth.ts`
- Test: `packages/board/test/whiteboard/smooth.test.ts`

**Interfaces:**
- Consumes: `PointPair` from `./simplify`.
- Produces:
  - `export interface SmoothOptions { cornerAngle: number; minSegment: number; tolerance: number }` — radians; world units; world units.
  - `export function isCorner(prev: PointPair, at: PointPair, next: PointPair, cornerAngle: number): boolean` — the turning angle between `at − prev` and `next − at` is ≥ `cornerAngle`; a zero-length side counts as a corner (no direction).
  - `export function smoothSegment(prev: PointPair | null, from: PointPair, to: PointPair, next: PointPair | null, options: SmoothOptions): PointPair[]` — the points strictly between `from` and `to` on the curve; `[]` when `|to − from| < minSegment`. A `null` neighbour is a one-sided end: use the reflection (`prev = 2·from − to`, `next = 2·to − from`).
  - `export function smoothStroke(samples: PointPair[], options: SmoothOptions): PointPair[]` — every sample in order, with each segment's `smoothSegment` points between. Segment `j` (`samples[j] → samples[j+1]`) gets `prev = samples[j−1]` unless `j = 0` or `samples[j]` is a corner (then `null`), and `next = samples[j+2]` unless `j + 1` is the last index or `samples[j+1]` is a corner (then `null`).

> **Superseded during execution:** the one-sided-end reflection and the midpoint flattening rule below were replaced. One-sided ends use parabolic extrapolation through the three known samples (`prev = 3·from − 3·to + next`; `next = 3·to − 3·from + prev`), and flattening uses a per-piece cross-chord second-derivative bound (≤ tolerance, collinear runs add nothing, ≤ 64 pieces) because the midpoint rule missed S-bends. The rest of this plan is unchanged.

Flattening rule (not determined by the signatures): evaluate the curve at the segment's parameter midpoint; `d` = its distance from the chord midpoint; split into `k = max(1, ceil(sqrt(d / tolerance)))` equal parameter steps and return the `k − 1` interior points.

- [ ] **Step 1: Write the failing tests** (`options = { cornerAngle: Math.PI / 3, minSegment: 4, tolerance: 0.25 }` unless stated)

| Test name | Input | Assertion |
| --- | --- | --- |
| `a straight run gains no points` | `[[0,0],[10,0],[20,0],[30,0]]` | output `toEqual` input |
| `passes through every sample, in order` | 12 samples on a circle r = 50 (every 30°) | each sample appears in the output, in order |
| `a coarse circle becomes round` | same 12 samples | max over output segments (endpoints and midpoints) of `|distance to centre − 50|` < 0.5; the raw chords' value is 1.70 |
| `a zigzag keeps its corners` | `[[0,0],[20,20],[40,0],[60,20],[80,0]]` | output `toEqual` input |
| `a turn under the corner angle is rounded, at or over it stays sharp` | three samples 30 apart turning 55° vs 65° | 55°: output longer than 3 points; 65°: output `toEqual` input |
| `short segments are left alone` | samples 3 apart along a curve | output `toEqual` input |
| `a hairpin turn stays a sharp point` | `[[0,0],[30,0],[0,1]]` | output `toEqual` input |
| `repeated samples stay finite` | `[[0,0],[0,0],[30,10],[60,0]]` | every coordinate finite |
| `two samples are a straight segment` | `[[0,0],[30,10]]` | output `toEqual` input |
| `isCorner` | 90° turn / 10° turn / zero-length side | true / false / true |

- [ ] **Step 2: Run and see them fail** — `bunx nx test board -- test/whiteboard/smooth.test.ts` → FAIL (module not found).
- [ ] **Step 3: Implement `smooth.ts`** per the Interfaces and the flattening rule. Centripetal knots: `t_{i+1} = t_i + |p_{i+1} − p_i|^0.5`, guarding zero-length gaps (treat as a tiny epsilon) so repeated samples stay finite.
- [ ] **Step 4: Run and see them pass** — same command → PASS.
- [ ] **Step 5: Commit** — `git add packages/board/src/whiteboard/geometry/smooth.ts packages/board/test/whiteboard/smooth.test.ts` and `git commit -m "feat(board): smooth pen samples into a curve that keeps sharp corners"` (with trailers).

---

### Task 2: The pen stores smoothed strokes

**Files:**
- Modify: `packages/board/src/whiteboard/editor/tools/pen.ts`
- Test: `packages/board/test/whiteboard/editor-create.test.ts` (pen tests), `packages/board/test/whiteboard/busy-board.test.ts` (budget)
- Modify: `packages/board/README.md` (one line: pen strokes are smoothed as drawn, sharp corners kept)

**Interfaces:**
- Consumes: `smoothSegment`, `isCorner`, `SmoothOptions` (Task 1).
- Produces: no new public API. Constants in pen.ts: `CORNER_ANGLE = Math.PI / 3`, `SMOOTH_MIN_SEGMENT_PX = 4`, `SMOOTH_TOLERANCE_PX = 0.25`; options built per move as `{ cornerAngle: CORNER_ANGLE, minSegment: SMOOTH_MIN_SEGMENT_PX / zoom, tolerance: SMOOTH_TOLERANCE_PX / zoom }`.

Behaviour: the pen keeps the raw `samples` (relative to the stroke origin, after the existing `MIN_STEP_PX` filter) and a `settled` prefix. When sample `n` arrives, segment `n − 2` becomes final (its `next` and the corner test at sample `n − 1` are now known) and is appended to `settled` with sample `n − 1`; the stored points are `settled` + the one-sided segment `n − 1` (`next = null`) + sample `n`. The result equals `smoothStroke(samples, options)` at every move. pointerUp only simplifies and rounds, as today; cancel is unchanged.

- [ ] **Step 1: Write the failing tests** (zoom 1 unless stated; read points as world `[x + px, y + py]`)

| Test name | Gesture | Assertion |
| --- | --- | --- |
| `a quick curve is drawn round` | `dragPath` through 12 points on a circle r = 50 centred (200, 200) | finished stroke: max `|distance to centre − 50|` over segment endpoints and midpoints < 1.0 (raw chords: 1.70) |
| `a zigzag keeps its sharp corners` | `dragPath` `(0,0)→(40,40)→(80,0)→(120,40)` | every zigzag vertex is a stored point within 0.5; no stored point farther than 0.5 from the zigzag |
| `the stroke doesn't change when the pen lifts` | 12-point circle; read the stroke before `input.up` and after | each polyline within 0.55 of the other at every vertex |
| `the live stroke matches smoothStroke` | 12-point circle, check after each move | stored points `toEqual` `smoothStroke(samples, options)` (samples = the moves' relative points) |
| `the eraser cuts a smoothed stroke where it is drawn` | 12-point circle drawn, then eraser `drag` (200,120)→(200,180) across its top | 2 pen shapes; every point of both pieces lies within 0.01 of the stroke's stored polyline before the cut |
| `a long stroke stays cheap per move` (busy-board.test.ts) | 2000-sample wavy stroke | median time of the last 100 moves < 1 ms |

Existing pen tests (`stays where it was drawn`, `keeps its detail zoomed in`, `simplified and rounded`, `thins points`, dot, second finger) must still pass unchanged.

- [ ] **Step 2: Run and see them fail** — `bunx nx test board -- test/whiteboard/editor-create.test.ts test/whiteboard/busy-board.test.ts` → the new curve/live tests FAIL (strokes are stored as straight chords).
- [ ] **Step 3: Implement** the behaviour above in `pen.ts`; update its JSDoc (strokes are smoothed as drawn, corners kept) and the README line.
- [ ] **Step 4: Run the whole board suite** — `bunx nx test board` → all PASS; `bunx tsc --noEmit -p packages/board` clean; Prettier clean.
- [ ] **Step 5: Commit** — `git commit -m "feat(board): smooth pen strokes as they are drawn, keeping sharp corners"` (with trailers).
