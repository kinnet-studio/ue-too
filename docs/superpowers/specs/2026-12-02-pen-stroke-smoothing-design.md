# Smoother pen strokes — design (short)

Date: 2026-12-02
Status: approved 2026-12-02
Package: `@ue-too/board` (`@ue-too/board/whiteboard`, the pen tool)

## Intent

Pen strokes look stiff where they bend. A stroke is drawn straight through the
points the pointer reports; a fast hand produces few points, so a curve shows
up as a chain of straight pieces with visible joins. The owner wants those
joins rounded, so strokes look less stiff, while keeping the partial eraser
(it cuts only what it passes over) working exactly.

## Decisions made by the owner

1. **Corners drawn on purpose stay sharp** (the point of a Z, a zigzag, the
   corner of a 4). Only the stiff joins of a curve are rounded.
2. **Approach A**: smooth while drawing and store the smoothed points.

## Goals

- Curves drawn quickly come out as curves, not chains of straight pieces.
- Sharp corners stay where and as they were drawn.
- The eraser cuts exactly what is on screen (it already cuts the stored
  points; the stored points are now the smooth stroke).
- A stroke does not change shape when the pen lifts (the #477 guarantee:
  within half a screen pixel of the live stroke).

## Non-goals

- Smoothing strokes that already exist (they keep their shape).
- Brush effects: pressure, tapering, variable width.
- Reading the browser's coalesced pointer events for more real samples
  (possible follow-up; would complement this).

## Anti-goals

- A zigzag turning into a wave, or any visible change on lift (what #477 fixed).
- The eraser cutting somewhere other than where the ink is.
- Noticeable lag between the pointer and the stroke.

## Approaches considered

- **A. Smooth while drawing, store the result — chosen.** Fill in curve points
  between pointer samples as the stroke is drawn, leaving sharp turns alone.
  The stored points are what's on screen, so rendering stays straight-through
  and the eraser stays exact. Only new strokes change.
- **B. Smooth only at render time — rejected.** Smooths old strokes too, but
  the eraser would cut the stored straight line a few pixels off the visible
  curve, pieces would change shape near a cut, and the curve through the
  simplified points could differ from the live one (the #477 risk).
- **C. Render-time smoothing plus cutting along the curve — rejected.** Exact
  and smooths old strokes, but two geometry paths and the most complexity.

## How it works

- **Where:** the pen tool (`editor/tools/pen.ts`) and a new internal geometry
  helper (`geometry/smooth.ts`, not exported). The renderer, the eraser, the
  document model and the snapshot format are unchanged.
- **Curve:** a centripetal Catmull–Rom curve through the pointer samples. It
  passes through every sample (so it never strays from where the pointer
  actually was) and doesn't overshoot or loop.
- **Sharp corners:** a sample where the stroke turns by at least a threshold
  angle is a corner. The curve ends there on each side (one-sided tangent), so
  the corner stays a sharp point at the sample. Proposed threshold: 60°
  (Claude's call; tuned by the tests below).
- **Which joins:** only segments longer than a few screen pixels are filled in;
  short ones are already smooth. Filled-in points are spaced so the stored
  line stays within about a quarter screen pixel of the curve.
- **Live drawing:** a segment's curve needs the sample after it. The newest
  segment is drawn using the direction so far and refined when the next
  sample arrives; this happens at the pen tip and is not noticeable. Nothing
  is recomputed when the pen lifts, so the lift keeps the #477 guarantee: the
  existing simplification (within 0.5 screen px) runs as today.
- **Units:** all thresholds are in screen pixels at the zoom the stroke is
  drawn at, like the pen's existing ones.

## Tests (to be planned)

- A fast circle (few samples) comes out round: the stored stroke stays close
  to the true circle, much closer than today's straight chords.
- A zigzag keeps its sharp vertices within 0.5 px of the drawn points.
- The existing "finished stroke stays where it was drawn" / "keeps its detail
  zoomed in" tests still pass (the curve passes through every sample).
- No change on lift: the stroke just before and just after pointerUp differ by
  at most 0.5 screen px.
- The eraser cuts a smoothed stroke where it is drawn (an existing cut test on
  a curved stroke).
- Frame budget: drawing stays cheap per pointer move.

## Left to the builder

- Exact corner threshold and minimum segment length (proposals above).
- Flattening density (proposal: within ~0.25 screen px of the curve).
- Code structure of the helper.
