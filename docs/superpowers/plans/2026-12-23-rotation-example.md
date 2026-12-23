# Rotation Example Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an example page where Alt/Option + scroll and a two-finger twist rotate the board.

**Architecture:** Both gestures emit the board's own `rotate`, `pan` and `zoom` outputs through its `InputOrchestrator`, so they pass the camera mux like built-in input. Scroll is a `VanillaKMTEventParser` subclass. Twist is a `TWISTING` state added with `expandTouchInputStateMachine`. The rig rotates around the view centre, so each `rotate` is followed by a `pan` that puts the pivot back.

**Tech Stack:** TypeScript, Vite, `@ue-too/board`, `@ue-too/animate`, `bun:test`, pre-installed Playwright for checks.

**Spec:** `docs/superpowers/specs/2026-12-23-rotation-example-design.md`

## Global Constraints

- Change only `apps/examples`, the root `README.md` and `packages/board/README.md`. No package code.
- Scroll: 0.15° per px of `deltaY`, capped at 15° per event; latch gap 150 ms; Ctrl wins over Alt.
- Twist dead zone: 10°. Compass reset: 400 ms, shorter way, instant with `prefers-reduced-motion`.
- The page keeps the default `alignCoordinateSystem = true` (y down), so no y flips.
- Every i18n key goes in both `en.ts` and `zh-TW.ts`.
- Prettier on touched files. Commits: `feat(examples): …`.

## Review Focus

1. **Fingers cross ±180°.** The angle change stays small instead of jumping by 360°. Task 2.
2. **Third finger, or lift and re-place one finger.** The twist ends, no jump, and the next one needs a fresh 10°. Task 2.
3. **Alt released during trackpad momentum.** Still rotates, no pan. Task 1.
4. **Rotating during the compass reset.** The reset stops and the user keeps the view. Task 3.
5. **Compass clicked, then Space + drag.** Pans; doesn't press the button again. Task 3.

---

### Task 1: Alt/Option + scroll

**Files:**
- Create: `apps/examples/src/rotation/rotate-around.ts`, `apps/examples/src/rotation/rotate-wheel-parser.ts`
- Test: `apps/examples/test/rotation-wheel.test.ts`

**Interfaces — produces:**
- `rotateAround(contentAngle: number, pivotInViewPort: Point): RotateAroundOutput[]`: radians, positive is clockwise on screen. Returns `[{ type: 'rotate', deltaRotation: δ }, { type: 'pan', delta: R(-δ)·pivot − pivot }]` with `δ = -contentAngle`.
- `RotateAroundOutput = { type: 'rotate'; deltaRotation: number } | { type: 'pan'; delta: Point }`
- `class WheelGestureLatch { rotates(e: { altKey: boolean; ctrlKey: boolean; timeStamp: number }): boolean }`; a Ctrl event returns `false` and clears the latch.
- `wheelRotation(deltaY: number): number`: content angle in radians.
- `class RotateWheelEventParser extends VanillaKMTEventParser`: overrides `scrollHandler`. A rotating event calls `preventDefault()` and sends `rotateAround(...)` to `orchestrator.processInputEventOutput`, with the pivot from the canvas's bounding rect centre. Anything else goes to `super.scrollHandler(e)`.

- [ ] **Step 1: Write the failing tests**
  - `keeps the pivot fixed`: a real `DefaultBoardCamera` + `DefaultCameraRig` with rotation 0.7, zoom 2, position (30, -20). Apply the outputs of `rotateAround(0.4, { x: 120, y: -80 })` with `rotateBy` / `panByViewPort`. The world point under the pivot is the same before and after (6 decimals), and the rotation is 0.3.
  - `one notch is 15 degrees`: `wheelRotation(100)` ≈ `π/12`; `wheelRotation(-100)` ≈ `-π/12`; `wheelRotation(5000)` ≈ `π/12`.
  - `momentum after Alt is released still rotates`: Alt at t=0 → true; no Alt at t=100 → true; no Alt at t=240 → true; no Alt at t=400 → false.
  - `Alt during pan momentum does not rotate`: no Alt at 0 → false; Alt at 100 → false; Alt at 260 → true.
  - `Ctrl wins`: Ctrl + Alt → false; then Alt alone 10 ms later → true.
- [ ] **Step 2:** `cd apps/examples && bun test rotation-wheel` → FAIL, modules not found.
- [ ] **Step 3:** Implement both files.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** Commit `feat(examples): rotate the board with alt + scroll`.

### Task 2: Two-finger twist

**Files:**
- Create: `apps/examples/src/rotation/twist-touch-machine.ts`
- Test: `apps/examples/test/rotation-twist.test.ts`

**Interfaces:**
- Consumes: `rotateAround` from Task 1.
- Produces: `TWIST_DEAD_ZONE = Math.PI / 18`, and `createTwistTouchInputStateMachine(context: TouchContext)`, passed to `board.setTouchInputStateMachine`. States: `TouchStates | 'TWISTING'`.

**Approach:**
- Extend `PENDING` and `IN_PROGRESS`: before the inherited `touchmove` action, add the finger angle change (`angleSpan(previous, current)`) to a running total. A `touchmove` event guard targets `TWISTING` once `|total| >= TWIST_DEAD_ZONE`. Entering `PENDING` resets the total.
- `TWISTING` extends `IN_PROGRESS`. Its `touchmove` outputs `new OneFingerPanPinchingState().touchmove(...)` (exact pan and zoom), then `rotateAround(angleChange, currentMidpointInViewPort)`.

- [ ] **Step 1: Write the failing tests**, driving the machine with a `TouchInputTracker` over a stub 600 × 500 canvas at (0, 0)
  - `a 9 degree twist does not rotate`: no `rotate` output; state is `IN_PROGRESS`.
  - `rotation starts at 10 degrees without a jump`: move to 10° → no `rotate`, state `TWISTING`; move on to 13° → `deltaRotation` ≈ -3°.
  - `content stays under both fingers`: once twisting, apply one move that shifts, spreads and turns the fingers to a real camera rig; the world point under each finger is unchanged (6 decimals).
  - `crossing 180 degrees stays small`: while twisting, 179° → 181° gives `deltaRotation` ≈ -2°.
  - `a third finger ends the twist`: `touchstart` while twisting → not `TWISTING`; lift it, then turn 5° → no `rotate`.
  - `lifting and re-placing a finger resets the dead zone`: then turn 5° → no `rotate`.
- [ ] **Step 2:** `cd apps/examples && bun test rotation-twist` → FAIL, module not found.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** Commit `feat(examples): rotate the board with a two-finger twist`.

### Task 3: The page

**Files:**
- Create: `apps/examples/src/rotation/index.html`, `main.ts`, `compass.ts` (same folder)
- Modify: `apps/examples/vite.config.js` (`rotation` input), `apps/examples/src/index.html` (nav link and card after Navigation), `apps/examples/src/i18n/en.ts`, `apps/examples/src/i18n/zh-TW.ts`, `README.md`, `packages/board/README.md` (entry after Navigation)
- Test: `apps/examples/test/rotation-compass.test.ts`, plus a throwaway Playwright script in the scratchpad

**Interfaces:**
- Consumes: `RotateWheelEventParser(board.kmtInputStateMachine!, board.inputOrchestrator, canvas)`, assigned to `board.kmtParser`; `createTwistTouchInputStateMachine`.
- Produces: `contentDegrees(cameraRotation: number): number` (whole degrees, 0–359, clockwise); `resetTarget(cameraRotation: number): number` (0 or 2π, whichever is nearer).

**Decisions:**
- i18n keys: `nav.rotation`, `card.rotation.title`, `card.rotation.desc`, `rotation.title`, `rotation.desc`, `rotation.scroll`, `rotation.touch`, `rotation.reset` (the compass's `aria-label` and the instruction line). Reuse `controls.scroll-and-pan` and `controls.trackpad`.
- Layout follows `navigation/index.html`. The canvas sits in a `position: relative` wrapper with the compass `<button>` at its top right.
- The reset uses `Animation` like `camera-animation/main.ts`: `initateRotateTransition()`, then `notifyRotateToAnimationInput` + `cameraRig.rotateTo` each frame. It stops once `rotateStateMachine.currentState !== 'TRANSITION'`.
- After a mouse click (`event.detail > 0`) the compass blurs, so Space pans again.

- [ ] **Step 1:** Write failing tests: `contentDegrees(0)` = 0, `contentDegrees(3π/2)` = 90, `contentDegrees(0.001)` = 0 (never 360); `resetTarget(0.5)` = 0, `resetTarget(6)` = 2π.
- [ ] **Step 2:** `cd apps/examples && bun test rotation-compass` → FAIL.
- [ ] **Step 3:** Build the page and wire it up.
- [ ] **Step 4:** `bunx nx test examples` and `bunx nx build examples` → both succeed.
- [ ] **Step 5:** Check in Chromium with Playwright, against the dev server:
  - Alt + wheel over landmark A changes the compass angle by 15°, and A's label stays under the pointer.
  - A touch twist (CDP `Input.dispatchTouchEvent`) rotates; a straight pinch leaves 0°.
  - Compass click ends at 0°. Alt + wheel 100 ms into the reset leaves a non-zero angle that stays put.
  - After a compass click, Space + drag pans and the angle doesn't change.
  - No console errors. Screenshots at 1280 × 800 and on a phone, in both languages.
- [ ] **Step 6:** Commit `feat(examples): add a rotation example`, then push the branch.
