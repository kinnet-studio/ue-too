# Rotation example — design

> Update: the gestures have since moved into `@ue-too/board`. See
> `2026-12-23-board-rotation-gestures-design.md`; the example now only uses them.

## Intent

A page in `apps/examples` that lets visitors rotate the canvas, and shows
developers how to wire rotation to input. The board camera can already
rotate, but no default mouse, trackpad or touch input triggers it.

## Goals

- Mouse and trackpad: Alt/Option + scroll rotates around the pointer.
- Touch: a two-finger twist rotates around the point between the fingers,
  while the same fingers keep panning and zooming.
- A compass button shows the angle and returns the view to upright.
- The page is linked from the examples home page, in English and
  Traditional Chinese.

## Non-goals

- Changing `@ue-too/board` or its default gestures. If the page feels good,
  moving the gestures into the package is a follow-up.
- Rotating objects, or trackpad twist (only Safari reports it).

## Anti-goals

- Rotating by accident while pinching or panning.
- A jump when rotation starts, or the content sliding away from the
  fingers or pointer.

## Approaches

For touch:

1. **Two-finger twist (chosen by the user).** Familiar from map apps and
   needs no extra UI. Needs a dead zone to avoid accidental rotation.
2. **On-screen dial.** Easy to find and works with one finger, but shows
   off a widget instead of a gesture.
3. **Rotate mode button.** Precise, but adds a mode to remember.

For the modifier: Ctrl + scroll is already zoom (and trackpad pinch), and
Shift + scroll often becomes sideways scrolling, so Alt/Option.

## Behaviour

- **Scroll.** 0.15° per pixel of `deltaY`, so a 100 px mouse notch is 15°,
  capped at 15° per event. Scrolling down turns the content clockwise. Ctrl
  wins over Alt, so a pinch always zooms.
- **State machines.** Both gestures go through the input state machines
  (decided with the user during review): scroll as a `scrollWithAlt` event
  handled in `IDLE`, so it does nothing during a drag pan; twist as a
  `TWISTING` state.
- **Scroll latch.** Whether a scroll rotates is decided when it starts and
  holds until 150 ms pass without a wheel event. Trackpad momentum after
  Alt is released keeps rotating and never becomes a pan; pressing Alt
  during pan momentum doesn't start rotating.
- **Twist.** Two fingers pan and zoom as on the other pages until their
  twist adds up to 10°. From there the content follows both fingers (pan,
  zoom and rotate together). The first 10° are dropped, not applied late.
  Any finger going up or down ends the twist and resets the dead zone.
- **Compass.** A button in the canvas's top-right corner, with a needle
  that turns with the content and the content's angle, 0°–359° clockwise.
  Pressing it turns the view back to 0° by the shorter way in 400 ms, or at
  once with `prefers-reduced-motion`. A rotate gesture during that takes over.
- **Scene.** The Navigation example's kind of scene: a grid and labelled
  landmarks, on a 600 × 500 canvas that shrinks to fit a phone.

## Left to the builder

Styling of the compass, exact copy, and file layout.
