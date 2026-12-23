# Board Rotation Gestures Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship Alt/Option + scroll and two-finger twist rotation in `@ue-too/board` as opt-in state machines.

**Architecture:** Port the example's two machines (`apps/examples/src/rotation`) into `packages/board/src/input-interpretation`. They emit `rotate` with an anchor, which the orchestrator turns into a new `rotateByAt` on the rig. The example then uses the package.

**Tech Stack:** TypeScript, `@ue-too/being`, `bun:test`, Playwright for the example.

**Spec:** `docs/superpowers/specs/2026-12-23-board-rotation-gestures-design.md`

## Global Constraints

- No behaviour change without opting in. Existing board tests pass unedited.
- 0.15° per px, 15° cap, 150 ms latch, Ctrl over Alt; 10° twist dead zone.
- Both values of `alignCoordinateSystem` are supported and tested.
- Every new public API has JSDoc with an example, in the file's existing style.
- Commits: `feat(board)` for tasks 1–3; `refactor(examples)` and `docs(board)` in task 4.
- Run everything from the repo root through Nx: `bunx nx test board`.

## Review Focus

1. **Alt + scroll on a board that didn't opt in.** Zooms in mouse mode, pans in trackpad mode, as before. Task 2.
2. **A user's custom machine that only knows `scroll`.** Still gets Alt + scroll as `scroll`. Task 2.
3. **`alignCoordinateSystem = false`.** Same turn direction on screen, and the pivot stays put. Tasks 1–3.
4. **Rotation limits reached mid-gesture.** The view stops turning and doesn't slide. Task 1.
5. **Swapping machines after `setInputMode` or `disable()`.** Mode and disabled state survive. Task 2.

---

### Task 1: Rotate around a point

**Files:**
- Modify: `packages/board/src/camera/camera-rig/camera-rig.ts`, `packages/board/src/input-interpretation/input-orchestrator.ts`, `packages/board/src/input-interpretation/raw-input-publisher/raw-input-publisher.ts`, and the output types in `kmt-input-state-machine.ts` and `touch-input-state-machine.ts`
- Test: `packages/board/test/board-camera/camera-rig.test.ts`, new `packages/board/test/input-interpretation/rotate-output.test.ts`

**Interfaces — produces:**
- `CameraRig.rotateByAt(delta: number, at: Point): void`, with `at` in viewport coordinates like `zoomByAt`
- `{ type: 'rotate'; deltaRotation: number; anchorPointInViewPort?: Point }` in `KmtOutputEvent` and `TouchOutputEvent`
- `UserInputPublisher.notifyRotate(deltaRotation: number, anchorPoint?: Point)`, and `anchorPoint?: Point` on the rotate payload

- [ ] **Step 1:** Write failing tests
  - `rotateByAt keeps the world point under the anchor` (rotation 0.7, zoom 2, anchor (120, -80), 6 decimals).
  - `rotateByAt at a rotation limit does not move the camera`: at the limit already, then position and rotation are unchanged.
  - `rotateByAt does nothing when rotation is restricted`.
  - Orchestrator: with an anchor calls `rotateByAt`; without one the camera position is unchanged; `onInput`-style observers get the anchor.
- [ ] **Step 2:** `bunx nx test board` → the new tests fail.
- [ ] **Step 3:** Implement. `rotateByAt` compares `convertFromViewPort2WorldSpace(at)` before and after `rotateBy`, then `panByWorld`s the difference.
- [ ] **Step 4:** `bunx nx test board` → PASS.
- [ ] **Step 5:** Commit `feat(board): rotate the camera around a point`.

### Task 2: Alt/Option + scroll

**Files:**
- Create: `packages/board/src/input-interpretation/input-state-machine/rotatable-kmt-input-state-machine.ts`
- Modify: `input-state-machine/index.ts`, `kmt-input-state-machine.ts` (event and output types, worker proxy), `raw-input-parser/vanilla-kmt-event-parser.ts`, `boardify/index.ts`
- Test: `packages/board/test/input-interpretation/rotatable-kmt-input-state-machine.test.ts`, `packages/board/test/boardify/set-kmt-input-state-machine.test.ts`

**Interfaces:**
- Consumes: the anchored `rotate` event from Task 1.
- Produces: `scrollWithAlt: ScrollWithCtrlEventPayload` in `KmtInputEventMapping`; `rotateByScroll(context: KmtInputContext, payload: ScrollWithCtrlEventPayload): KmtOutputEvent`; `createRotatableKmtInputStateMachine(context: KmtInputContext): KmtInputStateMachine`; `Board.setKmtInputStateMachine<Machine extends StateMachine>(createMachine: (context: KmtInputContext) => Machine): Machine`.

- [ ] **Step 1:** Write failing tests
  - Port the example's wheel tests, with the latch tested through the parser.
  - `a board that did not opt in zooms on Alt + scroll in kmt mode` and `… pans in trackpad mode`: same camera result as the same scroll without Alt.
  - `a custom machine without scrollWithAlt receives scroll`, exactly once.
  - `the web worker proxy leaves scrollWithAlt unhandled`.
  - `with a flipped y axis`: same on-screen direction, pivot fixed.
  - Setter: keeps the input mode, keeps a disabled parser disabled, returns the machine, and switches back with `createKmtInputStateMachine`.
- [ ] **Step 2:** `bunx nx test board` → the new tests fail.
- [ ] **Step 3:** Implement. The latch lives in `VanillaKMTEventParser`. `deltaRotation` is the negated content angle when aligned, and the content angle when y is flipped.
- [ ] **Step 4:** `bunx nx test board` → PASS.
- [ ] **Step 5:** Commit `feat(board): opt-in alt + scroll rotation`.

### Task 3: Two-finger twist

**Files:**
- Create: `packages/board/src/input-interpretation/input-state-machine/rotatable-touch-input-state-machine.ts`
- Modify: `input-state-machine/index.ts`
- Test: `packages/board/test/input-interpretation/rotatable-touch-input-state-machine.test.ts`

**Interfaces:**
- Consumes: the anchored `rotate` event from Task 1.
- Produces: `RotatableTouchStates = TouchStates | 'TWISTING'`; `createRotatableTouchInputStateMachine(context: TouchContext)`; `expandRotatableTouchInputStateMachine`, with the shape of `expandOneFingerPanTouchInputStateMachine`.

- [ ] **Step 1:** Write failing tests: port all 10 example twist tests, and run `content stays under both fingers` for both `alignCoordinateSystem` values. Add `expand… can add a state and keeps the twist`.
- [ ] **Step 2:** `bunx nx test board` → the new tests fail.
- [ ] **Step 3:** Implement from `twist-touch-machine.ts`. Each created machine keeps its own twist total.
- [ ] **Step 4:** `bunx nx test board` → PASS.
- [ ] **Step 5:** Commit `feat(board): opt-in two-finger twist rotation`.

### Task 4: Example and docs

**Files:**
- Modify: `apps/examples/src/rotation/main.ts`, `packages/board/README.md`, `packages/board/src/input-interpretation/README.md`
- Delete: the example's `rotate-around.ts`, `rotate-kmt-machine.ts`, `rotate-wheel-parser.ts`, `twist-touch-machine.ts`, and their two test files, now ported

- [ ] **Step 1:** Switch the example to the two setter calls. Document both opt-ins next to one-finger pan, including the one-or-the-other limit.
- [ ] **Step 2:** Tests, side by side: `bunx nx test board`, `bunx nx test examples`, `bunx nx build examples` → all succeed.
- [ ] **Step 3:** Repeat the rotation example's browser checks (wheel, twist, slide before the second finger, mid-drag, compass) → same results. On the Base example, Alt + scroll still zooms.
- [ ] **Step 4:** `bun run build` → every package builds with its type declarations.
- [ ] **Step 5:** `bun run bump-version:dry-run` → a minor bump.
- [ ] **Step 6:** Commit as two commits: `refactor(examples): use the board's rotation gestures` and `docs(board): document the rotation gestures`.
