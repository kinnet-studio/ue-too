# Rotation gestures in @ue-too/board — design

## Intent

Let board users turn on rotation without copying the rotation example. The
camera, mux and orchestrator already handle rotation, but no built-in input
machine produces it.

```ts
board.setKmtInputStateMachine(createRotatableKmtInputStateMachine); // Alt/Option + scroll
board.setTouchInputStateMachine(createRotatableTouchInputStateMachine); // two-finger twist
```

## Goals

- One opt-in per input method, each usable alone, also without `Board`
  (own parser and machine, as in the Pixi and Konva examples).
- An app that doesn't opt in behaves exactly as before.
- Rotation around a point is a camera rig operation, and works with either
  y-axis direction.
- The gestures feel the same as in the rotation example.

## Non-goals

- Rotation on by default, or an `enableRotation` flag.
- One-finger pan and twist in one machine. Map-style apps will want it, so
  it is the likely next step.
- Options for sensitivity or dead zone. Snapping to angles.
- Rotation through `KmtInputStateMachineWebWorkerProxy`.

## Approaches

1. **Extended state machines, swapped in (chosen).** Same shape as one-finger
   pan, and shows the user which machine is running.
2. **A flag on `Board`.** Shorter, but hides the machine, so it can't be
   combined with a user's own extension, and does nothing outside `Board`.
3. **On by default.** No setup, but apps that never expected a rotated view
   would start rotating after an upgrade.

## Behaviour

- **Rotate event.** `{ type: 'rotate', deltaRotation, anchorPointInViewPort? }`,
  for both KMT and touch outputs. With an anchor, the orchestrator calls the
  new `CameraRig.rotateByAt(delta, anchor)`; without one, `rotateBy` as today.
  `onInput('rotate')` also reports the anchor when there is one.
- **`rotateByAt`.** Rotates, then pans so the world point under the anchor
  stays there. If rotation is clamped or restricted, it pans only for the
  rotation that happened. Position limits still apply.
- **Scroll.** Same numbers as the example: 0.15° per pixel, at most 15° per
  event, 150 ms latch, Ctrl wins over Alt, scrolling down turns the content
  clockwise on screen for either y direction. Only `IDLE` reacts.
- **Fallback.** The parser sends `scrollWithAlt`. If the machine doesn't
  handle it, the parser sends the same payload as `scroll`. So Alt + scroll
  still zooms or pans on stock machines and on users' own ones. The web
  worker proxy reports `scrollWithAlt` as unhandled, for the same reason.
- **Twist.** Same as the example: 10° dead zone, then pan, zoom and rotate
  together. Finger positions are followed at all times, so changing fingers
  causes no jump.
- **`setKmtInputStateMachine(createMachine)`.** Mirrors the touch setter: the
  machine is built from the board's own context, a disabled parser stays
  disabled, input mode and `alignCoordinateSystem` keep applying, and it
  returns the machine with its real type.

## Compatibility

A minor release (`feat(board)`). Two type-level effects, neither at runtime:
code that implements `CameraRig` itself must add `rotateByAt`, and an
exhaustive `switch` over `TouchOutputEvent` gains a `rotate` case.

## Composing with a user's own machine

- KMT: the scroll action is exported as `rotateByScroll`, to use as a
  `scrollWithAlt` reaction in `expandKmtInputStateMachine`.
- Touch: `expandRotatableTouchInputStateMachine`, like the other two machines.
