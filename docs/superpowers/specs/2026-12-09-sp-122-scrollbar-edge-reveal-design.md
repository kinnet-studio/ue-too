# Reveal hidden canvas scroll bars from the edge — design (SP-122)

Date: 2026-12-09
Status: approved 2026-12-09
Package: `@ue-too/board-pixi-react-integration` (`ScrollBarDisplay`)
Ships as: a `fix:` on `main`, cherry-picked to `version/0.18.0` and released as 0.18.6 for StitchPress (azabu), which pins 0.18.4

## Intent

`ScrollBarDisplay` fades both thumbs out 3 s after the last camera change.
Its `shouldShow` includes `isHorizontalHovered` / `isVerticalHovered`, so
hovering is meant to bring a thumb back. That can never happen: while hidden,
each thumb has `pointerEvents: 'none'`, so `onPointerEnter` never fires, and the
thumb is the only element (there is no track). The thumbs come back only on a
pan, zoom or canvas resize. A user looking for the scroll bar to drag it can't
find it, and a keyboard user can't Tab to it either (`tabIndex` is `-1` while
hidden).

Confirmed against the published 0.18.4 source (identical to `main` at
`9e912a4`): the hover branch of `shouldShow` is unreachable once hidden.

## Goals

- Moving a mouse or pen onto the canvas's bottom or right edge brings the
  thumbs back, with no pan or zoom.
- A hidden scroll bar never takes a canvas press, click or move.
- A scroll bar is reachable with Tab whenever its axis has a thumb, not only
  in the 3 s after a camera change.

## Non-goals

- No change to how the thumbs look, the 3 s hide delay, the 180 ms fade, or
  drag and keyboard panning.
- No scroll bar track (no click-on-track paging).
- No change to the scroll bar geometry (`useViewportScrollBar`). The stale thumb
  after a `boundaries` change is SP-121, in different files.
- No new public API.

## Anti-goals

- An invisible element that intercepts canvas input. This is why the card's
  "invisible hover strip" and "transparent thumb keeps pointer events"
  options were rejected.
- Thumbs flashing up while the user draws or drags on the canvas near an edge.

## Decisions made by the owner

1. **Edge proximity** (Approach A below), not an invisible track or an
   always-hit-testable thumb.
2. **The fix lives in ue-too**, not as a fork of `ScrollBarDisplay` in azabu.
3. **Thumbs stay in the Tab order** whenever their axis has a thumb.

## Approaches

- **A. Edge proximity (chosen).** A listener on the Pixi canvas element
  watches `pointermove`. Near the bottom or right edge it reveals the thumbs.
  It never calls `preventDefault` or `stopPropagation`, and hidden thumbs keep
  `pointer-events: none`, so the canvas receives exactly the input it does today.
- **B. Invisible hover strip (rejected).** An always-interactive band along each
  edge. Canvas presses inside the band hit the strip, which conflicts with
  "a hidden scroll bar doesn't block canvas interactions".
- **C. Transparent thumb keeps pointer events (rejected).** It is the simplest,
  but the invisible thumb swallows canvas presses wherever it sits.

## Design

### Behaviour

- **Reveal zone:** within `16` CSS px of the canvas's bottom edge (horizontal
  thumb) or right edge (vertical thumb), measured from the canvas element's
  `getBoundingClientRect()`. The thumb itself occupies 2–12 px from the edge, so
  the zone covers it plus a 4 px margin. An axis only counts if it has a thumb
  (`horizontalLength` / `verticalLength` > 0). A point outside the canvas
  rectangle never counts.
- **Who reveals:** a `pointermove` whose `pointerType` is `mouse` or `pen` and
  whose `buttons` is `0` (a hover). Touch never reveals: it has no hover, and
  a touch pan already shows the thumbs. A move with a button held (drawing,
  dragging a shape) never reveals, which avoids the second anti-goal.
- **Both thumbs reveal together.** Pan, hover and focus already show both;
  edge proximity follows the same rule.
- **While the pointer is in the zone** the thumbs stay shown, whatever the hide
  timer does.
- **Leaving the zone** means a hover move outside it, a move with a button
  pressed, a non-mouse or non-pen move, or `pointerleave` on the canvas.
  Leaving re-arms the existing 3 s hide timer (`setIsVisible(true)` +
  `scheduleHide()`). A small overshoot doesn't flicker. When the pointer moves
  from the zone onto the thumb, the canvas's `pointerleave` fires first, so the
  thumbs stay visible until the thumb's own `pointerenter` sets the hover
  state. There is no frame in which they disappear.
- **Tab order:** the horizontal thumb has `tabIndex={0}` whenever
  `horizontalLength > 0`; likewise for the vertical one. Otherwise `-1`.
  Focus still reveals (the existing `onFocus` path).

### Structure

- New `src/components/canvas/scrollbar-reveal.ts`. These are pure, with no
  React and no DOM, and are internal like `scrollbar-pan.ts` (not exported from
  the package index):
  - `SCROLLBAR_REVEAL_EDGE_PX = 16`
  - `isScrollBarRevealHover({ pointerType, buttons }) => boolean`
  - `scrollBarEdgeProximity(rect, point, has, edgePx?) => { horizontal, vertical }`
- `scrollbar.tsx` gains:
  - one state flag, `isEdgeNear`, ORed into `shouldShow`;
  - one effect that adds `pointermove` and `pointerleave` listeners to
    `result.components.app.canvas` (passive, removed on cleanup, re-added when
    `result` or an axis's presence changes);
  - per-axis `tabIndex`.

### Tests

- `test/scrollbar-reveal.test.ts`: the pure helpers (zone edges inclusive,
  outside the rectangle, axis without a thumb, pointer types, buttons).
- `test/scrollbar-display.test.tsx`: `ScrollBarDisplay` rendered under jsdom
  with a real `DefaultBoardCamera` and a stub `app`. It uses fake timers for
  the 3 s delay and dispatches `MouseEvent`s typed `pointermove`, because
  jsdom 22 has no `PointerEvent`. It pins the reveal, the no-reveal cases, the
  linger after leaving, that hidden thumbs keep `pointer-events: none` and
  that the listener leaves the event untouched, and the Tab order. A
  throwaway spike confirmed this harness runs under `bun test` in this
  package: it reproduced today's `pointer-events: none` / `tabIndex -1`
  hidden state.

## Shipping

1. A PR to `main` titled `fix(board-pixi-react-integration): …`. ue-too
   squash-merges, so the title becomes the one commit on `main`. This is the
   same path #458 (the Windows wheel-zoom fix) took into 0.18.5.
2. After it merges, the owner cherry-picks that squash commit onto
   `version/0.18.0` and runs "Publish to NPM" there. Inference sees only a fix,
   so the result is **0.18.6** (dist-tag `latest-0.18`). `main` picks the fix
   up in its next minor.
3. azabu picks it up in a separate StitchPress card that bumps every
   `@ue-too/*` package from 0.18.4 to 0.18.6. That bump also brings in 0.18.5,
   whose built-in wheel-zoom cap stacks with azabu's own
   `wheel-zoom-sensitivity.ts` wrapper. The owner chose to keep today's wheel
   zoom, so that card adjusts azabu's wrapper (an azabu-only change).

## Left to the builder

- Exact names of locals and handlers inside `scrollbar.tsx`.
- Whether the effect reads the axis presence through refs or dependencies, as
  long as the listener never goes stale (tests pin the behaviour).
