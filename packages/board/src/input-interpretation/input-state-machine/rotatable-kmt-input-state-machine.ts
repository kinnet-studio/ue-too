import { convertFromWindow2ViewPortWithCanvasOperator } from '../../utils/coorindate-conversion';
import { KmtInputContext } from './kmt-input-context';
import {
    KmtInputEventMapping,
    KmtInputEventOutputMapping,
    KmtInputStateMachine,
    KmtInputStates,
    KmtOutputEvent,
    ScrollWithCtrlEventPayload,
    expandKmtInputStateMachine,
} from './kmt-input-state-machine';

const DEGREE = Math.PI / 180;
/** A standard mouse wheel notch is 100 pixels: 15 degrees. */
const WHEEL_ROTATION_PER_PIXEL = 0.15 * DEGREE;
const MAX_WHEEL_ROTATION = 15 * DEGREE;

/**
 * Turns a scroll into a rotation around the pointer.
 *
 * @param context - Canvas and coordinate system access
 * @param payload - Where the pointer is in the window, and how far it scrolled
 * @returns A `rotate` output anchored at the pointer
 *
 * @remarks
 * The reaction {@link createRotatableKmtInputStateMachine} gives
 * `scrollWithAlt`, exported so you can add it to a machine of your own.
 *
 * Scrolling down turns the content clockwise on screen, whichever way the
 * y axis points: 0.15° per pixel, and at most 15° per event.
 *
 * @category Input State Machine - KMT
 *
 * @example
 * ```typescript
 * const machine = expandKmtInputStateMachine<ExpEvents, ExpContext, ExpStates, ExpOut>(
 *     context,
 *     (stock, extend) => ({
 *         ...stock,
 *         IDLE: extend(stock.IDLE, {
 *             eventReactions: {
 *                 scrollWithAlt: { action: rotateByScroll, defaultTargetState: 'IDLE' },
 *             },
 *         }),
 *         PLACEMENT: new PlacementState(),
 *     })
 * );
 * ```
 */
export function rotateByScroll(
    context: KmtInputContext,
    payload: ScrollWithCtrlEventPayload
): KmtOutputEvent {
    const contentAngle = Math.max(
        -MAX_WHEEL_ROTATION,
        Math.min(MAX_WHEEL_ROTATION, payload.deltaY * WHEEL_ROTATION_PER_PIXEL)
    );
    return {
        type: 'rotate',
        // The content turns the opposite way to the camera, and clockwise on
        // screen is the negative direction when the y axis points up
        deltaRotation: context.alignCoordinateSystem
            ? -contentAngle
            : contentAngle,
        anchorPointInViewPort: convertFromWindow2ViewPortWithCanvasOperator(
            { x: payload.x, y: payload.y },
            context.canvas,
            { x: context.canvas.width / 2, y: context.canvas.height / 2 },
            !context.alignCoordinateSystem
        ),
    };
}

/**
 * Creates a KMT input state machine where Alt/Option + scroll rotates the
 * camera around the pointer.
 *
 * @param context - The input context, e.g. an {@link ObservableInputTracker}
 * @returns A machine that takes the same events as
 * {@link createKmtInputStateMachine}'s
 *
 * @remarks
 * An opt-in alternative to the board's default KMT machine, where
 * Alt + scroll does the same as a plain scroll. Everything else is the same.
 * Like the other scrolls, it only works in `IDLE`, so not during a drag.
 *
 * {@link VanillaKMTEventParser} decides whether a scroll rotates when the
 * scroll starts. A trackpad's momentum keeps rotating after Alt is released.
 *
 * To add rotation to a machine of your own, see {@link rotateByScroll}.
 *
 * @category Input State Machine - KMT
 *
 * @example
 * ```typescript
 * const board = new Board(canvas);
 * board.setKmtInputStateMachine(createRotatableKmtInputStateMachine);
 * ```
 *
 * @see {@link createRotatableTouchInputStateMachine} for the touch gesture
 */
export function createRotatableKmtInputStateMachine(
    context: KmtInputContext
): KmtInputStateMachine {
    return expandKmtInputStateMachine<
        KmtInputEventMapping,
        KmtInputContext,
        KmtInputStates,
        KmtInputEventOutputMapping
    >(context, (stock, extend) => ({
        ...stock,
        IDLE: extend(stock.IDLE, {
            eventReactions: {
                scrollWithAlt: {
                    action: rotateByScroll,
                    defaultTargetState: 'IDLE',
                },
            },
        }),
    }));
}
