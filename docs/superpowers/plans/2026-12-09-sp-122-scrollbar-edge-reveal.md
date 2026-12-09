# SP-122 Reveal Hidden Canvas Scroll Bars From the Edge Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When a mouse or pen hovers within 16 px of the canvas's bottom or right edge, `ScrollBarDisplay` brings its hidden thumbs back. Hidden thumbs still never take canvas input, and each thumb stays in the Tab order whenever its axis has one.

**Architecture:** Two pure helpers in a new internal module (`scrollbar-reveal.ts`) decide what counts as a revealing hover and which edge the pointer is near. `ScrollBarDisplay` adds a passive `pointermove`/`pointerleave` listener on the Pixi canvas element. That listener drives one new state flag, `isEdgeNear`, which is ORed into the existing `shouldShow`. Leaving the zone re-arms the existing 3 s hide timer.

**Tech Stack:** React 19, `@ue-too/board` (`DefaultBoardCamera`, `getScrollBar`), `bun test` with jsdom 22 for the component test, Nx.

**Spec:** `docs/superpowers/specs/2026-12-09-sp-122-scrollbar-edge-reveal-design.md`

## Global Constraints

- Reveal zone: `SCROLLBAR_REVEAL_EDGE_PX = 16` CSS px, inclusive, measured from the canvas element's `getBoundingClientRect()`. Bottom edge → horizontal thumb, right edge → vertical thumb. A point outside the rectangle never counts.
- Only `pointerType` `mouse` or `pen` with `buttons === 0` reveals. Touch, or any button held, does not.
- Both thumbs reveal together (same `shouldShow`, as pan/hover/focus already do).
- The listener is passive: it never calls `preventDefault`, `stopPropagation` or `stopImmediatePropagation`. Hidden thumbs keep `pointerEvents: 'none'`.
- Leaving the zone (hover move outside, a move with a button held, a touch move, or `pointerleave`) calls `setIsVisible(true)` + `scheduleHide()`, so the thumbs linger for the existing `hideAfterMs` (3000) and then fade.
- `tabIndex` is `0` when that axis's length (`horizontalLength` / `verticalLength`) is `> 0`, else `-1`. It no longer depends on `shouldShow`.
- No change to: thumb styling, `hideAfterMs`, `fadeMs`, drag and keyboard panning, `useViewportScrollBar`, the package's public exports.
- Run package tasks from the repo root via Nx (`bunx nx test board-pixi-react-integration`), never `cd` + `bun run`. New files are Prettier-formatted (4 spaces, single quotes). `scrollbar.tsx` is not reformatted (see Task 2 Step 5).
- PR title (it becomes the squash commit cherry-picked onto `version/0.18.0`): `fix(board-pixi-react-integration): reveal hidden scroll bars when the pointer nears the canvas edge`.

## Review Focus

1. **Pointer slides from the zone onto the revealed thumb.** The canvas gets `pointerleave` before the thumb gets `pointerenter`. The thumbs must stay visible across that hand-off, not blink out. This relies on the leave path setting `isVisible` true. Pinned by Task 2 `pointerleave on the canvas counts as leaving the zone`.
2. **A canvas that isn't at the window's top-left.** In the azabu pages the canvas sits under a header. The zone must follow the canvas rectangle, not the window edges. Pinned by Task 1 (offset rect) and Task 2 `measures the zone from the canvas rectangle`.
3. **Drawing or dragging near an edge.** A move with a button held must not reveal, and if the pointer was already in the zone it counts as leaving. Pinned by Task 1 (`buttons`) and Task 2 `touch, or a mouse with a button held, does not reveal`.
4. **The Pixi app is re-created (HMR, route remount).** The listener must move to the new canvas, and the old one must stop revealing. Pinned by Task 2 `follows a replaced canvas and cleans up on unmount`.
5. **Camera with no scroll bars, or only one** (rotated, or no boundaries on one axis; note that leaving `boundaries` out does *not* do this, because `DefaultBoardCamera` then defaults to ±10000 on both axes). Hovering an edge with no thumb must do nothing, and zero-size thumbs must not become Tab stops. Pinned by Task 2 `a camera without thumbs neither reveals nor takes Tab` and `each axis reveals and takes Tab only if it has a thumb`.

---

### Task 1: Pure reveal helpers

**Files:**
- Create: `packages/board-pixi-react-integration/src/components/canvas/scrollbar-reveal.ts`
- Test: `packages/board-pixi-react-integration/test/scrollbar-reveal.test.ts`

**Interfaces:**
- Produces (internal, like `scrollbar-pan.ts`; do **not** add to `components/canvas/index.ts`):
  - `export const SCROLLBAR_REVEAL_EDGE_PX = 16;`
  - `export type ScrollBarRevealRect = { left: number; top: number; right: number; bottom: number };`
  - `export type ScrollBarAxes = { horizontal: boolean; vertical: boolean };`
  - `export function isScrollBarRevealHover(event: { pointerType: string; buttons: number }): boolean`. True only for `mouse`/`pen` with `buttons === 0`.
  - `export function scrollBarEdgeProximity(rect: ScrollBarRevealRect, point: { x: number; y: number }, has: ScrollBarAxes, edgePx: number = SCROLLBAR_REVEAL_EDGE_PX): ScrollBarAxes`. If the point is outside the rectangle (edges inclusive), both are false. Otherwise `horizontal = has.horizontal && rect.bottom - point.y <= edgePx` and `vertical = has.vertical && rect.right - point.x <= edgePx`.
- Each export gets a JSDoc line (package standard). The `SCROLLBAR_REVEAL_EDGE_PX` doc says why it is 16: the thumb sits 2–12 px from the edge, plus a 4 px margin.

- [ ] **Step 1: Write the failing tests** (globals `describe`/`it`/`expect`, as in `scrollbar-pan.test.ts`)

```ts
import {
    SCROLLBAR_REVEAL_EDGE_PX,
    isScrollBarRevealHover,
    scrollBarEdgeProximity,
} from '../src/components/canvas/scrollbar-reveal';

const rect = { left: 0, top: 0, right: 1200, bottom: 800 };
const both = { horizontal: true, vertical: true };

describe('isScrollBarRevealHover', () => {
    it('accepts a hovering mouse or pen', () => {
        expect(isScrollBarRevealHover({ pointerType: 'mouse', buttons: 0 })).toBe(true);
        expect(isScrollBarRevealHover({ pointerType: 'pen', buttons: 0 })).toBe(true);
    });
    it('rejects touch and any held button', () => {
        expect(isScrollBarRevealHover({ pointerType: 'touch', buttons: 0 })).toBe(false);
        expect(isScrollBarRevealHover({ pointerType: 'mouse', buttons: 1 })).toBe(false);
        expect(isScrollBarRevealHover({ pointerType: 'pen', buttons: 1 })).toBe(false);
        expect(isScrollBarRevealHover({ pointerType: 'mouse', buttons: 4 })).toBe(false);
    });
});

describe('scrollBarEdgeProximity', () => {
    it('is 16 px', () => expect(SCROLLBAR_REVEAL_EDGE_PX).toBe(16));
    it('bottom edge band is inclusive at 16 px', () => {
        expect(scrollBarEdgeProximity(rect, { x: 600, y: 784 }, both)).toEqual({ horizontal: true, vertical: false });
        expect(scrollBarEdgeProximity(rect, { x: 600, y: 783 }, both)).toEqual({ horizontal: false, vertical: false });
    });
    it('right edge band is inclusive at 16 px', () => {
        expect(scrollBarEdgeProximity(rect, { x: 1184, y: 400 }, both)).toEqual({ horizontal: false, vertical: true });
        expect(scrollBarEdgeProximity(rect, { x: 1183, y: 400 }, both)).toEqual({ horizontal: false, vertical: false });
    });
    it('the corner is near both', () => {
        expect(scrollBarEdgeProximity(rect, { x: 1199, y: 799 }, both)).toEqual(both);
    });
    it('a point outside the rect is near neither', () => {
        expect(scrollBarEdgeProximity(rect, { x: 600, y: 801 }, both)).toEqual({ horizontal: false, vertical: false });
        expect(scrollBarEdgeProximity(rect, { x: -1, y: 795 }, both)).toEqual({ horizontal: false, vertical: false });
        expect(scrollBarEdgeProximity(rect, { x: 1201, y: 400 }, both)).toEqual({ horizontal: false, vertical: false });
    });
    it('follows an offset rect, not the window', () => {
        const offset = { left: 100, top: 50, right: 1300, bottom: 850 };
        expect(scrollBarEdgeProximity(offset, { x: 700, y: 845 }, both).horizontal).toBe(true);
        expect(scrollBarEdgeProximity(offset, { x: 700, y: 795 }, both).horizontal).toBe(false);
        expect(scrollBarEdgeProximity(offset, { x: 50, y: 845 }, both).horizontal).toBe(false);
    });
    it('an axis without a thumb is never near', () => {
        expect(
            scrollBarEdgeProximity(rect, { x: 1190, y: 795 }, { horizontal: false, vertical: true })
        ).toEqual({ horizontal: false, vertical: true });
    });
    it('takes a custom band', () => {
        expect(scrollBarEdgeProximity(rect, { x: 600, y: 796 }, both, 4).horizontal).toBe(true);
        expect(scrollBarEdgeProximity(rect, { x: 600, y: 795 }, both, 4).horizontal).toBe(false);
    });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `bunx nx test board-pixi-react-integration`
Expected: FAIL — `scrollbar-reveal` module not found.

- [ ] **Step 3: Implement the helpers** in `scrollbar-reveal.ts` per the Interfaces block.

- [ ] **Step 4: Run to verify it passes**

Run: `bunx nx test board-pixi-react-integration`
Expected: PASS (the existing 15 tests plus the new ones).

- [ ] **Step 5: Commit**

```bash
git add packages/board-pixi-react-integration/src/components/canvas/scrollbar-reveal.ts packages/board-pixi-react-integration/test/scrollbar-reveal.test.ts
git commit -m "fix(board-pixi-react-integration): add scroll bar edge-reveal helpers"
```

---

### Task 2: `ScrollBarDisplay` reveals from the edge and stays tabbable

**Files:**
- Modify: `packages/board-pixi-react-integration/src/components/canvas/scrollbar.tsx`. Specifically: the state block near `const [isVisible …]`; `shouldShow` (line ~90); both thumbs' `tabIndex` (lines ~303 and ~353).
- Test: `packages/board-pixi-react-integration/test/scrollbar-display.test.tsx` (new; first DOM test in this package)

**Interfaces:**
- Consumes (Task 1): `isScrollBarRevealHover`, `scrollBarEdgeProximity`.
- Produces: no new exports. `ScrollBarDisplay`'s props and rendered markup are unchanged apart from `tabIndex`.

**Component change (what to write):**
- `const [isEdgeNear, setIsEdgeNear] = useState(false)`, plus a ref mirroring it so the listener can compare without being re-created.
- `shouldShow` gains `|| isEdgeNear`.
- A `useEffect` keyed on `result`, `hasHorizontal` (`(scrollBar.horizontalLength ?? 0) > 0`), `hasVertical` and `scheduleHide`. It returns early unless `result.initialized && result.success && result.components.app.renderer != null`. It takes `const canvas = result.components.app.canvas` and adds:
  - `pointermove` (`{ passive: true }`): if `!isScrollBarRevealHover(e)`, the pointer is not near. Otherwise near = `scrollBarEdgeProximity(canvas.getBoundingClientRect(), { x: e.clientX, y: e.clientY }, { horizontal: hasHorizontal, vertical: hasVertical })` with either axis true.
  - `pointerleave`: not near.
  - On a change of near: set the ref and `setIsEdgeNear(next)`. When `next` is false, also `setIsVisible(true); scheduleHide();`.
  - Cleanup removes both listeners and resets near to false (`ref` + `setIsEdgeNear(false)`), so a replaced canvas can't leave the thumbs stuck on.
- Horizontal thumb `tabIndex={hasHorizontal ? 0 : -1}`, vertical `tabIndex={hasVertical ? 0 : -1}`.

- [ ] **Step 1: Write the failing tests**

Harness. jsdom globals must exist **before** `react-dom` is imported (React DOM reads them at module load), hence the top-level `await import`s. A throwaway spike confirmed that this harness, Bun's `jest.useFakeTimers()` and `MouseEvent`s typed `pointermove` all work here (jsdom 22 has no `PointerEvent`).

```tsx
import { afterEach, describe, expect, it, jest } from 'bun:test';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true });
const g = globalThis as Record<string, unknown>;
g.window = dom.window;
g.document = dom.window.document;
g.HTMLElement = dom.window.HTMLElement;
g.navigator = dom.window.navigator;
g.IS_REACT_ACT_ENVIRONMENT = true;

const { act, useEffect } = await import('react');
const { createRoot } = await import('react-dom/client');
const { DefaultBoardCamera, createDefaultCameraRig } = await import('@ue-too/board');
const { PixiCanvasProvider, usePixiCanvas } = await import('../src/contexts');
const { ScrollBarDisplay } = await import('../src/components/canvas/scrollbar');

type Rect = { left: number; top: number; right: number; bottom: number };

function makeCanvas(rect: Rect = { left: 0, top: 0, right: 1200, bottom: 800 }) {
    const canvas = document.createElement('canvas');
    canvas.getBoundingClientRect = () =>
        ({ ...rect, x: rect.left, y: rect.top, width: rect.right - rect.left, height: rect.bottom - rect.top, toJSON() {} }) as DOMRect;
    document.body.appendChild(canvas);
    return canvas;
}

function makeComponents(canvas: HTMLCanvasElement, withBoundaries = true) {
    const camera = new DefaultBoardCamera({
        viewPortWidth: 1200,
        viewPortHeight: 800,
        ...(withBoundaries ? { boundaries: { min: { x: -5000, y: -5000 }, max: { x: 5000, y: 5000 } } } : {}),
    });
    return {
        app: { canvas, renderer: { width: 1200, height: 800, on() {}, off() {} } },
        camera,
        cameraRig: createDefaultCameraRig(camera),
    };
}

function Seed({ components }: { components: unknown }) {
    const { setResult } = usePixiCanvas();
    useEffect(() => {
        setResult({ initialized: true, success: true, components } as never);
    }, [components]);
    return null;
}

// mount() renders <PixiCanvasProvider><Seed/><ScrollBarDisplay/></PixiCanvasProvider> into a
// fresh host under act(); returns { host, root, rerender(components) }.
// thumbs(host) -> { h, v } via querySelector('[aria-label="Horizontal scrollbar"]') / "Vertical scrollbar".
// shown(el) = el.style.opacity === '0.9' && el.style.pointerEvents === 'auto'
// hidden(el) = el.style.opacity === '0' && el.style.pointerEvents === 'none'
// idle() = act(() => jest.advanceTimersByTime(3000))
// move(canvas, x, y, { pointerType = 'mouse', buttons = 0 } = {}) dispatches, under act():
//   const ev = new dom.window.MouseEvent('pointermove', { clientX: x, clientY: y, buttons, bubbles: true, cancelable: true });
//   Object.defineProperty(ev, 'pointerType', { value: pointerType });
//   returns canvas.dispatchEvent(ev)
// leave(canvas) dispatches new dom.window.MouseEvent('pointerleave') under act().
// beforeEach: jest.useFakeTimers(). afterEach: unmount under act(), document.body.innerHTML = '', jest.useRealTimers().
```

Tests (`describe('ScrollBarDisplay edge reveal')`). Each one mounts, then calls `idle()` first so the thumbs start hidden:

```tsx
it('hidden thumbs ignore the pointer but stay reachable by Tab', ...);
// expect hidden(h) && hidden(v); expect(h.tabIndex).toBe(0); expect(v.tabIndex).toBe(0)

it.each([
    ['bottom', 600, 784],
    ['right', 1184, 400],
])('a mouse within 16 px of the %s edge reveals both thumbs', ...);
// move(canvas, x, y) -> shown(h) && shown(v)

it('hovering 17 px from both edges does not reveal', ...);
// move(canvas, 1183, 783) -> hidden(h) && hidden(v)

it('touch, or a mouse with a button held, does not reveal', ...);
// move(canvas, 600, 795, { pointerType: 'touch' }) -> hidden(h)
// move(canvas, 600, 795, { buttons: 1 }) -> hidden(h)

it('stays shown while the pointer stays in the zone, past the hide delay', ...);
// move(canvas, 600, 795); act(() => jest.advanceTimersByTime(5000)); move(canvas, 610, 795) -> shown(h)
// and after one more advanceTimersByTime(5000) with no move -> still shown(h)

it('leaving the zone keeps the thumbs for the hide delay, then hides them', ...);
// move(canvas, 600, 795); move(canvas, 600, 400)
// advanceTimersByTime(2999) -> shown(h); advanceTimersByTime(1) -> hidden(h)

it('pointerleave on the canvas counts as leaving the zone', ...);
// move(canvas, 600, 795); leave(canvas) -> shown(h)  (no blink at the hand-off to the thumb)
// advanceTimersByTime(2999) -> shown(h); advanceTimersByTime(1) -> hidden(h)

it('a held button while in the zone counts as leaving it', ...);
// move(canvas, 600, 795); move(canvas, 600, 795, { buttons: 1 })
// advanceTimersByTime(3000) -> hidden(h)

it('measures the zone from the canvas rectangle, not the window', ...);
// canvas = makeCanvas({ left: 100, top: 50, right: 1300, bottom: 850 })
// move(canvas, 700, 795) -> hidden(h); move(canvas, 700, 845) -> shown(h)

it('leaves the event alone', ...);
// const seen: Event[] = []; canvas.addEventListener('pointermove', e => seen.push(e));  (added after mount)
// const notCancelled = move(canvas, 600, 795)
// expect(notCancelled).toBe(true); expect(seen).toHaveLength(1); expect(seen[0].defaultPrevented).toBe(false)

it('a camera without thumbs neither reveals nor takes Tab', ...);
// makeComponents(canvas, { rotated: true })  (camera.setRotation(PI/4) -> both lengths 0;
//   NOT 'no boundaries': DefaultBoardCamera defaults to ±10000 on both axes. Corrected during execution.)
// move(canvas, 1195, 795) -> h.style.opacity === '0'; h.tabIndex === -1; v.tabIndex === -1

it('follows a replaced canvas and cleans up on unmount', ...);
// mount with canvasA; rerender with makeComponents(canvasB); idle()
// move(canvasA, 600, 795) -> hidden(h); move(canvasB, 600, 795) -> shown(h)
// const off = jest.spyOn(canvasB, 'removeEventListener'); unmount under act()
// expect(off).toHaveBeenCalledWith('pointermove', expect.any(Function), ...) and with 'pointerleave'
//   (match on the first argument; the options argument may vary)
```

- [ ] **Step 2: Run to verify the right tests fail**

Run: `bunx nx test board-pixi-react-integration`
Expected: FAIL. The reveal, linger and Tab tests fail: thumbs stay `opacity: '0'` / `pointer-events: none` after a hover, and `tabIndex` is `-1`. These pass already: `hovering 17 px…`, `touch…`, `a held button…`, `leaves the event alone`, `a camera without thumbs…`. They are regression pins, so passing now is fine.

- [ ] **Step 3: Implement the component change** described above.

- [ ] **Step 4: Run to verify everything passes**

Run: `bunx nx test board-pixi-react-integration`
Expected: PASS, every test in the package.

- [ ] **Step 5: Type-check, build and format**

Run: `bunx nx build board-pixi-react-integration`
Expected: success (tsc declaration emit over `src` is clean).

Run: `bunx prettier --check packages/board-pixi-react-integration/src/components/canvas/scrollbar-reveal.ts packages/board-pixi-react-integration/test/scrollbar-reveal.test.ts packages/board-pixi-react-integration/test/scrollbar-display.test.tsx`
Expected: all three pass. Run `bunx prettier --write` on those three only if they don't. Do **not** run Prettier on `scrollbar.tsx`: it already fails Prettier on `main` (as do 5 other files in this package), and reformatting it would bury the fix in a whole-file diff. Match its existing style in the lines you touch.

- [ ] **Step 6: Commit**

```bash
git add packages/board-pixi-react-integration/src/components/canvas/scrollbar.tsx packages/board-pixi-react-integration/test/scrollbar-display.test.tsx
git commit -m "fix(board-pixi-react-integration): reveal hidden scroll bars when the pointer nears the canvas edge"
```

---

### After the tasks (owner steps, not the builder's)

1. Open the PR to `main` with the title from Global Constraints; squash-merge.
2. Cherry-pick the squash commit onto `version/0.18.0` and run "Publish to NPM" there (`version-type` auto → patch). Expect **0.18.6** under dist-tag `latest-0.18`.
3. The StitchPress follow-up card then bumps azabu's `@ue-too/*` to 0.18.6 and keeps today's wheel zoom (see the spec's Shipping section).
